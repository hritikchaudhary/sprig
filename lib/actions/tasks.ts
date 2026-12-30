"use server";

import { and, eq, exists, isNull } from "drizzle-orm";
import { gardenDueAt } from "@/lib/civil-day";
import { z } from "zod";
import { unscopedDb as db } from "@/lib/db";
import { requireUserId } from "@/lib/tenant";
import { plants, tasks } from "@/db/schema";
import { refreshCare } from "@/lib/care";
import { ok, err } from "@/lib/result";

const input = z
  .object({
    plantId: z.string().min(1),
    title: z.string().trim().min(1).max(200),
    body: z.string().max(5000).optional(),
    day: z.string(),
    requestId: z.uuid().optional(),
  })
  .strict();

export async function createTask(opts: z.input<typeof input>) {
  const userId = await requireUserId();
  const parsed = input.safeParse(opts);
  if (!parsed.success) return err("Enter a title of 1 to 200 characters and a valid date.");
  const { plantId, title, body, day, requestId } = parsed.data;
  const dueAt = gardenDueAt(day);
  if (dueAt == null) return err("Choose a valid date.");
  const result = await db.transaction(async (tx) => {
    const [plant] = await tx
      .select({ id: plants.id })
      .from(plants)
      .where(and(eq(plants.id, plantId), eq(plants.userId, userId), isNull(plants.archivedAt)))
      .for("share");
    if (!plant) return err("Plant not found or archived.");
    const id = requestId ?? crypto.randomUUID();
    const [row] = await tx
      .insert(tasks)
      .values({ id, userId, plantId, title, body, dueAt })
      .onConflictDoNothing({ target: tasks.id })
      .returning();
    if (row) return ok(row);
    // A lost response can be retried with the same form request id.
    const [prior] = await tx
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, id), eq(tasks.userId, userId), eq(tasks.plantId, plantId)));
    if (prior && prior.title === title && prior.dueAt === dueAt && prior.body === (body ?? null))
      return ok(prior);
    return err("This task has changed. Refresh before adding another.");
  });
  if (result.ok) refreshCare(plantId);
  return result;
}

function activeTask(id: string, userId: string) {
  return and(
    eq(tasks.id, id),
    eq(tasks.userId, userId),
    exists(
      db
        .select({ id: plants.id })
        .from(plants)
        .where(and(eq(plants.id, tasks.plantId), eq(plants.userId, userId), isNull(plants.archivedAt)))
        .for("share"),
    ),
  );
}

export async function completeTask(id: string) {
  const userId = await requireUserId();
  const completedAt = Date.now();
  const [row] = await db
    .update(tasks)
    .set({ completedAt })
    .where(and(activeTask(id, userId), isNull(tasks.completedAt)))
    .returning();
  if (!row) return err("Task completed, removed or archived. Check the refreshed garden.");
  refreshCare(row.plantId);
  return ok({ completedAt });
}

export async function undoTask(id: string, completedAt: number) {
  const userId = await requireUserId();
  if (!Number.isSafeInteger(completedAt)) return err("This task has already changed.");
  const [row] = await db
    .update(tasks)
    .set({ completedAt: null })
    .where(and(activeTask(id, userId), eq(tasks.completedAt, completedAt)))
    .returning();
  if (!row) return err("This task has already changed.");
  refreshCare(row.plantId);
  return ok(null);
}

export async function deleteTask(id: string) {
  const userId = await requireUserId();
  const [row] = await db
    .delete(tasks)
    .where(and(activeTask(id, userId), isNull(tasks.completedAt)))
    .returning();
  if (!row) return err("This task has already changed.");
  refreshCare(row.plantId);
  return ok(null);
}
