"use server";
import { and, eq, isNull } from "drizzle-orm";
import { gardenDueAt } from "@/lib/civil-day";
import { addDays } from "date-fns";
import { unscopedDb as db } from "@/lib/db";
import { requireUserId } from "@/lib/tenant";
import { plants, schedules, taskTypes, type TaskType } from "@/db/schema";
import { intervalBounds } from "@/lib/intervals";
import { err, ok } from "@/lib/result";
import { refreshCare } from "@/lib/care";

export async function upsertSchedule(opts: {
  plantId: string;
  taskType: TaskType;
  intervalDays: number;
  customLabel?: string | null;
  scheduleId?: string;
  revision?: string;
  nextDate?: string;
}) {
  const userId = await requireUserId();
  const { plantId, taskType, intervalDays } = opts;
  if (typeof plantId !== "string" || (opts.customLabel != null && typeof opts.customLabel !== "string"))
    return err("Check the plant and task name.");
  if (!taskTypes.includes(taskType)) return err("Choose a task.");
  const [min, max] = intervalBounds[taskType];
  if (!Number.isInteger(intervalDays) || intervalDays < min || intervalDays > max)
    return err(`Enter a whole number from ${min} to ${max} days.`);
  const customLabel = taskType === "custom" ? opts.customLabel?.trim() : null;
  if (customLabel && customLabel.length > 200) return err("Use 200 characters or fewer for the task name.");
  if (taskType === "custom" && !customLabel) return err("Enter a task name.");
  const result = await db.transaction(async (tx) => {
    // Serialize adds on this plant, including PostgreSQL's distinct NULL labels.
    const [parent] = await tx
      .select()
      .from(plants)
      .where(and(eq(plants.id, plantId), eq(plants.userId, userId), isNull(plants.archivedAt)))
      .for("update");
    if (!parent) return err("Plant not found or archived.");
    const target = and(
      eq(schedules.plantId, plantId),
      eq(schedules.userId, userId),
      eq(schedules.taskType, taskType),
      customLabel ? eq(schedules.customLabel, customLabel) : isNull(schedules.customLabel),
    );
    const [existing] = await tx
      .select()
      .from(schedules)
      .where(and(target, opts.scheduleId ? eq(schedules.id, opts.scheduleId) : undefined));
    if (opts.scheduleId && (!existing || existing.revision !== opts.revision))
      return err("Schedule changed. Review the latest interval.");
    if (existing && !opts.scheduleId)
      return err("This task already has a schedule. Open Care on the plant to edit it.");
    const now = Date.now();
    const nextDueAt =
      opts.nextDate === undefined
        ? addDays(existing?.lastCompletedAt ?? now, intervalDays).getTime()
        : gardenDueAt(opts.nextDate, existing?.nextDueAt);
    if (nextDueAt == null) return err("Choose a valid date.");
    const [row] = existing
      ? await tx
          .update(schedules)
          .set({ intervalDays, nextDueAt, updatedAt: now })
          .where(and(target, eq(schedules.id, existing.id), eq(schedules.revision, existing.revision)))
          .returning()
      : await tx
          .insert(schedules)
          .values({ userId, plantId, taskType, customLabel, intervalDays, nextDueAt })
          .returning();
    return row ? ok(row) : err("Schedule changed. Please retry.");
  });
  refreshCare(plantId);
  return result;
}

async function changeSchedule(id: string, revision: string, enabled?: boolean) {
  const userId = await requireUserId();
  if (!id || !revision) return err("Refresh the schedule before changing it.");
  const target = and(eq(schedules.id, id), eq(schedules.userId, userId), eq(schedules.revision, revision));
  const row = await db.transaction(async (tx) => {
    const [parent] = await tx
      .select({ id: plants.id })
      .from(plants)
      .innerJoin(schedules, eq(schedules.plantId, plants.id))
      .where(and(target, eq(plants.userId, userId), isNull(plants.archivedAt)))
      .for("share", { of: plants });
    if (!parent) return;
    const match = and(target, eq(schedules.plantId, parent.id));
    const [changed] =
      enabled === undefined
        ? await tx.delete(schedules).where(match).returning()
        : await tx.update(schedules).set({ enabled, updatedAt: Date.now() }).where(match).returning();
    return changed;
  });
  if (!row) return err("Schedule changed. Refresh and try again.");
  refreshCare(row.plantId);
  return ok(row);
}
export async function toggleSchedule(id: string, enabled: boolean, revision: string) {
  if (typeof enabled !== "boolean") return err("Choose whether this schedule is enabled.");
  return changeSchedule(id, revision, enabled);
}
export async function deleteSchedule(id: string, revision: string) {
  return changeSchedule(id, revision);
}
