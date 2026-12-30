import { intervalBounds as bounds } from "./intervals";
import "server-only";
import { and, desc, eq, gte, lte, isNull } from "drizzle-orm";
import { addDays, differenceInCalendarDays } from "date-fns";
import { unscopedDb, type DB } from "@/lib/db";
import {
  careLog,
  settings,
  tasks,
  plants,
  schedules,
  type Schedule,
  type TaskType,
} from "@/db/schema";
import { plantCover } from "./plant-columns";
import { getWeatherSummary, humidityFactor } from "./weather";

const DAY = 24 * 60 * 60 * 1000;
export const ONE_DAY = DAY;

export function clampInterval(intervalDays: number, taskType: TaskType): number {
  // Relaxed bounds — some plants legitimately need very long intervals
  // (cacti/snake plants in winter can go 60-120 days without water; bonsai
  // can run multi-year repot cycles).
  const [min, max] = bounds[taskType];
  const n = Math.round(intervalDays);
  if (Number.isNaN(n)) return min;
  return Math.max(min, Math.min(max, n));
}

export function seasonalMultiplier(date: Date, taskType: TaskType, lat: number) {
  // Northern hemisphere by default; southern flips.
  const month = date.getMonth(); // 0-Jan
  const isSouthern = lat < 0;
  const adjusted = isSouthern ? (month + 6) % 12 : month;
  const isWinter = adjusted === 11 || adjusted <= 1; // Dec, Jan, Feb
  const isPeakSummer = adjusted >= 4 && adjusted <= 7; // May–Aug

  if (taskType === "water") {
    if (isWinter) return 1.4; // longer interval in winter
    if (isPeakSummer) return 0.85;
  }
  if (taskType === "fertilize") {
    if (isWinter) return 2.0; // skip / much less in winter
    if (isPeakSummer) return 0.9;
  }
  if (taskType === "mist") {
    if (isWinter) return 0.8; // mist more when air is dry
  }
  return 1.0;
}

// Recalculate only an active, owned schedule. Normal care goes through
// recordCare, which also writes the history event in the same transaction.
export async function recomputeNextDueAt(
  scheduleId: string,
  completedAt: number,
  userId: string,
): Promise<void> {
  const target = and(eq(schedules.id, scheduleId), eq(schedules.userId, userId), eq(schedules.enabled, true));
  const [row] = await unscopedDb
    .select({ schedule: schedules })
    .from(schedules)
    .innerJoin(plants, eq(plants.id, schedules.plantId))
    .where(and(target, eq(plants.userId, userId), isNull(plants.archivedAt)));
  if (!row) return;
  const { schedule } = row;
  const nextDueAt = await nextCompletion(schedule, completedAt);
  await unscopedDb.transaction(async (tx) => {
    const [parent] = await tx
      .select({ id: plants.id })
      .from(plants)
      .where(and(eq(plants.id, schedule.plantId), eq(plants.userId, userId), isNull(plants.archivedAt)))
      .for("share");
    if (parent)
      await tx
        .update(schedules)
        .set({ lastCompletedAt: completedAt, nextDueAt, updatedAt: Date.now() })
        .where(and(target, eq(schedules.plantId, parent.id), eq(schedules.revision, schedule.revision)));
  });
}

export async function nextCompletion(s: Schedule, completedAt: number) {
  const [row] = s.userId ? await unscopedDb.select().from(settings).where(eq(settings.userId, s.userId)) : [];
  let interval = s.intervalDays;
  if (row?.homeLat != null && row.homeLon != null) {
    const lat = row.homeLat,
      lon = row.homeLon;
    interval = Math.round(interval * seasonalMultiplier(new Date(completedAt), s.taskType, lat));
    if (s.taskType === "water") {
      const w = await getWeatherSummary({ lat, lon });
      if (w) interval = Math.round(interval * humidityFactor(w));
    }
  }
  return addDays(completedAt, clampInterval(interval, s.taskType)).getTime();
}

export async function buildInitialSchedules(opts: {
  userId: string;
  db?: DB;
  plantId: string;
  freq: Partial<Record<TaskType, number | null | undefined>>;
  startAt?: number;
  firstWater?: number;
}): Promise<void> {
  const startAt = opts.startAt ?? Date.now();
  const rows = (Object.entries(opts.freq) as [TaskType, number | null | undefined][])
    .filter(([, v]) => typeof v === "number" && v! > 0)
    .map(([taskType, days]) => ({
      userId: opts.userId,
      plantId: opts.plantId,
      taskType,
      intervalDays: clampInterval(days as number, taskType),
      nextDueAt:
        taskType === "water" && opts.firstWater !== undefined
          ? opts.firstWater
          : addDays(startAt, clampInterval(days as number, taskType)).getTime(),
    }));
  if (rows.length === 0) return;
  await (opts.db ?? unscopedDb).insert(schedules).values(rows);
}

// Reminders stop at the current instant. Agenda reads through the requested
// horizon in the same query and splits at its civil-day cutoff below.
export async function dueTasks(now: number, userId: string, cutoff = now, start?: number) {
  const rows = await unscopedDb
    .select({
      plant: plantCover,
      schedule: {
        id: schedules.id,
        revision: schedules.revision,
        taskType: schedules.taskType,
        customLabel: schedules.customLabel,
        nextDueAt: schedules.nextDueAt,
        intervalDays: schedules.intervalDays,
      },
    })
    .from(schedules)
    .innerJoin(plants, eq(plants.id, schedules.plantId))
    .where(
      and(
        eq(schedules.enabled, true),
        eq(schedules.userId, userId),
        lte(schedules.nextDueAt, cutoff),
        start === undefined ? undefined : gte(schedules.nextDueAt, start),
        isNull(plants.archivedAt),
        eq(plants.userId, userId),
      ),
    );
  return rows.map((r) => ({
    schedule: r.schedule,
    plant: r.plant,
    daysOverdue: Math.max(0, differenceInCalendarDays(now, r.schedule.nextDueAt)),
  }));
}

// One-offs share display fields only. They never enter the recurring reminder or log path.
export async function agenda(userId: string, now: number, cutoff: number, horizon: number, start?: number) {
  const [schedulesInRange, singles] = await Promise.all([
    dueTasks(now, userId, horizon, start),
    unscopedDb
      .select({ task: { id: tasks.id, title: tasks.title, dueAt: tasks.dueAt }, plant: plantCover })
      .from(tasks)
      .innerJoin(plants, eq(tasks.plantId, plants.id))
      .where(
        and(
          eq(tasks.userId, userId),
          eq(plants.userId, userId),
          isNull(tasks.completedAt),
          isNull(plants.archivedAt),
          lte(tasks.dueAt, horizon),
          start === undefined ? undefined : gte(tasks.dueAt, start),
        ),
      ),
  ]);
  const recurring = schedulesInRange.map((row) => ({ ...row, taskId: null }));
  const oneOffs = singles.map(({ plant, task }) => ({
    plant,
    taskId: task.id,
    daysOverdue: Math.max(0, differenceInCalendarDays(now, task.dueAt)),
    schedule: {
      id: "task-" + task.id,
      taskType: "custom" as const,
      customLabel: task.title,
      nextDueAt: task.dueAt,
      revision: null,
      intervalDays: null,
    },
  }));
  const all = [...recurring, ...oneOffs].sort((a, b) => a.schedule.nextDueAt - b.schedule.nextDueAt);
  return {
    due: all.filter((r) => r.schedule.nextDueAt <= cutoff),
    upcoming: all.filter((r) => r.schedule.nextDueAt > cutoff),
  };
}

/* Health-score heuristic.
 * Start at 100. Subtract for overdue tasks; subtract for recent skips.
 */
export async function computeHealthScore(plantId: string, userId: string): Promise<number> {
  const now = Date.now();
  const since = now - 30 * DAY;
  const plantSchedules = await unscopedDb
    .select()
    .from(schedules)
    .where(and(eq(schedules.plantId, plantId), eq(schedules.userId, userId), eq(schedules.enabled, true)));
  const recentLog = await unscopedDb
    .select()
    .from(careLog)
    .where(and(eq(careLog.plantId, plantId), eq(careLog.userId, userId), gte(careLog.occurredAt, since)))
    .orderBy(desc(careLog.occurredAt));

  let score = 100;
  for (const s of plantSchedules) {
    const overdueDays = Math.max(0, (now - s.nextDueAt) / DAY);
    if (overdueDays > 0) score -= Math.min(20, Math.round(overdueDays * 2));
  }
  const skips = recentLog.filter((r) => r.action === "skip").length;
  score -= Math.min(20, skips * 2);
  return Math.max(0, Math.min(100, score));
}
