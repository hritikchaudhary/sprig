"use server";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { unscopedDb as db } from "@/lib/db";
import { requireUserId } from "@/lib/tenant";
import { ok, err } from "@/lib/result";
import { notes, plants, photos } from "@/db/schema";

const draft = z.strictObject({
  plantId: z.string().min(1),
  body: z.string().trim().min(1),
  photoId: z.string().min(1).nullish(),
  occurredAt: z.number().int().min(0).max(8640000000000000).optional(),
  requestId: z.uuid().optional(),
});

export async function addNote(opts: z.input<typeof draft>) {
  const userId = await requireUserId();
  const parsed = draft.safeParse(opts);
  if (!parsed.success) return err("Write a note and check its date before saving.");
  const { plantId, body, photoId, occurredAt, requestId } = parsed.data;
  const result = await db.transaction(async (tx) => {
    const [plant] = await tx
      .select({ id: plants.id })
      .from(plants)
      .where(and(eq(plants.id, plantId), eq(plants.userId, userId)))
      .for("share");
    if (!plant) return err("Plant not found.");
    if (photoId) {
      const [photo] = await tx
        .select({ id: photos.id })
        .from(photos)
        .where(and(eq(photos.id, photoId), eq(photos.plantId, plantId), eq(photos.userId, userId)))
        .for("share");
      if (!photo) return err("Photo not found on this plant.");
    }
    const id = requestId ?? crypto.randomUUID();
    const [added] = await tx
      .insert(notes)
      .values({ id, userId, plantId, body, photoId, occurredAt: occurredAt ?? Date.now() })
      .onConflictDoNothing({ target: notes.id })
      .returning({ id: notes.id });
    if (added) return ok(null);
    const [existing] = await tx
      .select()
      .from(notes)
      .where(and(eq(notes.id, id), eq(notes.userId, userId), eq(notes.plantId, plantId)));
    if (
      existing &&
      existing.body === body &&
      existing.photoId === (photoId ?? null) &&
      (occurredAt === undefined || existing.occurredAt === occurredAt)
    )
      return ok(null);
    return err("This note changed. Refresh the timeline before trying again.");
  });
  if (result.ok) revalidatePath(`/plants/${plantId}`);
  return result;
}

export async function deleteNote(plantId: string, id: string) {
  const userId = await requireUserId();
  const result = await db.transaction(async (tx) => {
    const [plant] = await tx
      .select({ id: plants.id })
      .from(plants)
      .where(and(eq(plants.id, plantId), eq(plants.userId, userId)))
      .for("share");
    if (!plant) return err("Plant not found.");
    const [row] = await tx
      .delete(notes)
      .where(and(eq(notes.id, id), eq(notes.plantId, plantId), eq(notes.userId, userId)))
      .returning({ id: notes.id });
    return row ? ok(null) : err("Note not found.");
  });
  if (result.ok) revalidatePath(`/plants/${plantId}`);
  return result;
}
