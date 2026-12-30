import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { addDays } from "date-fns";
import { careLog, plants, schedules, taskTypes } from "@/db/schema";
import { unscopedDb as db, type DB } from "./db";
import { nextCompletion } from "./schedule";
import { ok, err } from "./result";

export function refreshCare(plantId: string) {
  for (const path of ["/", "/plants", "/calendar", `/plants/${plantId}`]) revalidatePath(path);
}

const id = z.string().regex(/^[\w-]{1,128}$/);
const careInput = z
  .object({
    plantId: id,
    taskType: z.enum(taskTypes),
    scheduleId: id,
    revision: id,
    action: z.enum(["done", "skip", "snooze"]),
    reason: z.string().max(200).optional(),
    snoozeDays: z.number().int().optional(),
    requestId: z.uuid().optional(),
  })
  .strict();
export type CareInput = z.input<typeof careInput>;
const stale = "This schedule changed. Check the refreshed task before trying again.";

export async function recordCare(userId: string, input: CareInput) {
  const parsed = careInput.safeParse(input);
  if (!parsed.success) return err("Choose a valid care action.");
  const { plantId, taskType, scheduleId, revision, action, snoozeDays, reason, requestId } = parsed.data;
  if (action === "snooze" && ![1, 3, 7].includes(snoozeDays ?? 0))
    return err("Choose a valid snooze duration.");

  // A failed response can be retried with the same client request ID. Bind
  // the log ID to the exact edit. Another tap, owner, schedule, action or
  // revision must never inherit its Undo. Signed reminder links are single-use.
  const logId =
    requestId &&
    createHash("sha256")
      .update(
        JSON.stringify([
          userId,
          plantId,
          scheduleId,
          revision,
          taskType,
          action,
          reason,
          snoozeDays,
          requestId,
        ]),
      )
      .digest("base64url");
  async function retry(source: Pick<DB, "select">) {
    if (!logId) return err(stale);
    const [saved] = await source
      .select({ nextDueAt: schedules.nextDueAt })
      .from(careLog)
      .innerJoin(
        schedules,
        and(eq(careLog.scheduleId, schedules.id), eq(careLog.appliedRevision, schedules.revision)),
      )
      .innerJoin(plants, eq(plants.id, schedules.plantId))
      .where(
        and(
          eq(careLog.id, logId),
          eq(careLog.userId, userId),
          eq(careLog.plantId, plantId),
          eq(schedules.userId, userId),
          eq(schedules.id, scheduleId),
          eq(schedules.taskType, taskType),
          eq(plants.id, plantId),
          eq(plants.userId, userId),
          isNull(plants.archivedAt),
        ),
      );
    return saved ? ok({ logId, nextDueAt: saved.nextDueAt }) : err(stale);
  }
  const target = and(
    eq(schedules.id, scheduleId),
    eq(schedules.userId, userId),
    eq(schedules.plantId, plantId),
    eq(schedules.taskType, taskType),
    eq(schedules.enabled, true),
    eq(schedules.revision, revision),
  );
  const [row] = await db
    .select({ schedule: schedules })
    .from(schedules)
    .innerJoin(plants, eq(plants.id, schedules.plantId))
    .where(and(target, eq(plants.userId, userId), isNull(plants.archivedAt)));
  if (!row) return retry(db);
  const s = row.schedule;
  // Resolve any weather request before locking. A concurrent edit rotates revision.
  const now = Date.now();
  // Logging early completes the upcoming occurrence. Its successor must
  // advance from the scheduled date, even after an unusually long snooze.
  const anchor = Math.max(now, s.nextDueAt);
  const nextDueAt =
    action === "done"
      ? await nextCompletion(s, anchor)
      : addDays(
          anchor,
          action === "skip" ? Math.max(1, Math.round(s.intervalDays / 2)) : snoozeDays!,
        ).getTime();
  return db.transaction(async (tx) => {
    const [plant] = await tx
      .select({ id: plants.id })
      .from(plants)
      .where(and(eq(plants.id, plantId), eq(plants.userId, userId), isNull(plants.archivedAt)))
      .for("share");
    if (!plant) return err("Plant not found or archived.");
    const [changed] = await tx
      .update(schedules)
      .set({
        nextDueAt,
        lastCompletedAt: action === "done" ? now : s.lastCompletedAt,
        updatedAt: now,
      })
      .where(target)
      .returning();
    if (!changed) return retry(tx);
    const [log] = await tx
      .insert(careLog)
      .values({
        id: logId,
        userId,
        plantId,
        taskType,
        scheduleId,
        action,
        occurredAt: now,
        reason,
        snoozeDays: action === "snooze" ? snoozeDays : null,
        priorNextDueAt: s.nextDueAt,
        priorLastCompletedAt: s.lastCompletedAt,
        appliedRevision: changed.revision,
      })
      .returning();
    return ok({ logId: log.id, nextDueAt });
  });
}

export async function removeCare(userId: string, plantId: string, logId: string, restore: boolean) {
  const target = and(eq(careLog.id, logId), eq(careLog.userId, userId), eq(careLog.plantId, plantId));
  return db.transaction(async (tx) => {
    const [owner] = await tx
      .select({ id: plants.id })
      .from(plants)
      .where(
        and(
          eq(plants.id, plantId),
          eq(plants.userId, userId),
          restore ? isNull(plants.archivedAt) : undefined,
        ),
      )
      .for("share");
    if (!owner) return err("Plant not found or archived. Your history is unchanged.");
    const [log] = await tx.select().from(careLog).where(target).for("update");
    if (!log) return err("This entry has already been removed.");
    if (restore) {
      if (!log.scheduleId || !log.appliedRevision || log.priorNextDueAt == null)
        return err("This older entry has no restorable schedule.");
      const [restored] = await tx
        .update(schedules)
        .set({
          nextDueAt: log.priorNextDueAt,
          lastCompletedAt: log.priorLastCompletedAt,
          updatedAt: Date.now(),
        })
        .where(
          and(
            eq(schedules.userId, userId),
            eq(schedules.plantId, plantId),
            eq(schedules.taskType, log.taskType),
            eq(schedules.id, log.scheduleId),
            eq(schedules.revision, log.appliedRevision),
          ),
        )
        .returning();
      if (!restored) return err("Cannot undo because the schedule changed. Your newer changes are safe.");
    }
    await tx.delete(careLog).where(target);
    return ok(null);
  });
}
