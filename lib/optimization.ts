import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { addDays } from "date-fns";
import { and, eq, isNull } from "drizzle-orm";
import { notes, plants, schedules, settings, type TaskType } from "@/db/schema";
import { unscopedDb as db } from "@/lib/db";
import { err, ok } from "@/lib/result";
import { aiBlockedReason, unavailable } from "./ai/availability";
import { extractScheduleChanges, optimizeSchedule } from "./ai/callSites";
import { buildPlantContext } from "./ai/context";
import { getKey } from "./ai/crypto";
import { getPlantPhotoDataUrls } from "./ai/plantPhotos";
import { ScheduleOptimizationSchema } from "./ai/schemas";
import { clampInterval } from "./schedule";

type Interval = { days: number; date: number };
type Change = {
  taskType: TaskType;
  reason: string;
  before: (Interval & { revision: string }) | null;
  after: Interval | null;
};
export type Proposal = { changes: Change[]; rationale: string; ticket: string };
type Plan = { changes: Change[]; expires: number; undo: boolean };

// The client selects tasks by name. Only the server can set a due timestamp,
// authorize deleting a newly created row, or issue a revision-bound reversal.
function signature(owner: string, plant: string, payload: string) {
  return createHmac("sha256", getKey())
    .update(JSON.stringify(["schedule-v1", owner, plant, payload]))
    .digest();
}
function issue(owner: string, plant: string, changes: Change[], undo = false) {
  const payload = Buffer.from(
    JSON.stringify({ changes, undo, expires: Date.now() + 1800000 } satisfies Plan),
  ).toString("base64url");
  return payload + "." + signature(owner, plant, payload).toString("base64url");
}
function read(owner: string, plant: string, ticket: string): Plan | null {
  if (typeof ticket !== "string" || ticket.length > 65536) return null;
  const parts = ticket.split(".");
  if (parts.length !== 2) return null;
  const expected = signature(owner, plant, parts[0]);
  const supplied = Buffer.from(parts[1], "base64url");
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;
  const plan: Plan = JSON.parse(Buffer.from(parts[0], "base64url").toString());
  return plan.expires > Date.now() ? plan : null;
}

const active = (owner: string, plant: string) =>
  and(eq(plants.userId, owner), eq(plants.id, plant), isNull(plants.archivedAt));
const target = (owner: string, plant: string) =>
  and(eq(schedules.userId, owner), eq(schedules.plantId, plant));

export async function previewSchedule(owner: string, plantId: string, answer?: string) {
  const blocked = await aiBlockedReason(owner);
  if (blocked) return err(blocked);
  const [plant] = await db.select({ hero: plants.heroPhotoId }).from(plants).where(active(owner, plantId));
  if (!plant) return err("Plant not found or archived.");
  // Snapshot before the provider request. A slow answer cannot silently
  // reinterpret a change the gardener made while the request was in flight.
  const current = await db.select().from(schedules).where(target(owner, plantId));
  let generated;
  try {
    if (answer !== undefined) {
      if (typeof answer !== "string" || !answer.trim()) return err("Wait for a complete reply.");
      generated = await extractScheduleChanges({ transcript: answer.slice(-8000) });
    } else {
      const context = await buildPlantContext(owner, plantId);
      if (!context) return err("Plant not found.");
      const imageDataUrls = await getPlantPhotoDataUrls(owner, plantId, { max: 3, heroPhotoId: plant.hero });
      generated = await optimizeSchedule({ owner, plantId, context, imageDataUrls });
    }
  } catch {
    return err(unavailable);
  }
  const result = ScheduleOptimizationSchema.safeParse(generated);
  if (!result.success) return err("Could not read suggestions. Retry or edit the schedules manually.");
  const now = Date.now();
  const changes: Change[] = [];
  for (const adjustment of result.data.adjustments) {
    const taskType = adjustment.task_type;
    const matches = current.filter((row) => row.taskType === taskType);
    const previous = matches[0];
    if (matches.length > 1 || (previous && !previous.enabled) || changes.some((c) => c.taskType === taskType))
      continue;
    const days = clampInterval(adjustment.new_interval_days, taskType);
    if (days === previous?.intervalDays) continue;
    changes.push({
      taskType,
      reason: adjustment.reason.slice(0, 1000),
      before: previous
        ? { days: previous.intervalDays, date: previous.nextDueAt, revision: previous.revision }
        : null,
      after: { days, date: addDays(previous?.lastCompletedAt ?? now, days).getTime() },
    });
  }
  return ok({
    rationale: result.data.rationale,
    changes,
    ticket: issue(owner, plantId, changes),
  } satisfies Proposal);
}

export async function commitProposal(
  owner: string,
  plantId: string,
  ticket: string,
  selected: string[],
  scheduled = false,
) {
  const plan = read(owner, plantId, ticket);
  if (!plan) return err("This preview is invalid or expired. Request a new one.");
  if (!Array.isArray(selected) || !selected.length) return err("Choose at least one change.");
  const changes = plan.changes.filter((c) => selected.includes(c.taskType));
  if (changes.length !== selected.length) return err("Check your selection.");
  return db.transaction(async (tx) => {
    const [plant] = await tx
      .select({ id: plants.id })
      .from(plants)
      .where(active(owner, plantId))
      .for("update");
    if (!plant) return err("Plant not found or archived.");
    const [prefs] = await tx.select().from(settings).where(eq(settings.userId, owner)).for("share");
    if (!plan.undo && (prefs?.aiEnabled === false || (scheduled && !prefs?.autoOptimizeEnabled)))
      return err("These AI changes are turned off in Settings.");
    const current = await tx.select().from(schedules).where(target(owner, plantId)).for("update");
    const reverse: Change[] = [];
    // Validate the entire selection under lock before the first write.
    for (const c of changes) {
      const rows = current.filter((row) => row.taskType === c.taskType);
      if (rows.length > 1 || (rows[0]?.revision ?? null) !== (c.before?.revision ?? null))
        return err("Schedules changed. Review the latest dates before trying again.");
    }
    for (const c of changes) {
      const where = and(target(owner, plantId), eq(schedules.taskType, c.taskType));
      if (!c.after) {
        await tx.delete(schedules).where(where);
        continue;
      }
      const values = { intervalDays: c.after.days, nextDueAt: c.after.date, updatedAt: Date.now() };
      const [row] = c.before
        ? await tx.update(schedules).set(values).where(where).returning()
        : await tx
            .insert(schedules)
            .values({ ...values, userId: owner, plantId, taskType: c.taskType })
            .returning();
      reverse.push({
        taskType: c.taskType,
        before: { ...c.after, revision: row.revision },
        after: c.before,
        reason: "Undo",
      });
    }
    if (scheduled) {
      const body =
        "Automatic schedule changes\n" +
        changes
          .map((c) => c.taskType + ": " + (c.before?.days ?? "new") + " → " + c.after?.days + " days")
          .join("\n");
      await tx.insert(notes).values({ userId: owner, plantId, body, occurredAt: Date.now() });
    }
    return ok({ undo: plan.undo ? null : issue(owner, plantId, reverse, true), count: changes.length });
  });
}

export async function optimizeAllPlants(owner: string) {
  const rows = await db
    .select({ id: plants.id })
    .from(plants)
    .where(and(eq(plants.userId, owner), isNull(plants.archivedAt)));
  let changed = 0,
    errors = 0;
  for (const row of rows) {
    const [prefs] = await db.select().from(settings).where(eq(settings.userId, owner));
    if (!prefs?.autoOptimizeEnabled || !prefs.aiEnabled) break;
    const preview = await previewSchedule(owner, row.id);
    if (!preview.ok) {
      errors++;
      continue;
    }
    const tasks = preview.data.changes.map((c) => c.taskType);
    if (!tasks.length) continue;
    const result = await commitProposal(owner, row.id, preview.data.ticket, tasks, true);
    if (result.ok) changed++;
    else errors++;
  }
  return { total: rows.length, changed, errors };
}
