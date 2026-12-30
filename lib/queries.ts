import "server-only";
import { cache } from "react";
import {
  and,
  asc,
  between,
  count,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  ilike,
  isNull,
  or,
  sql,
} from "drizzle-orm";
import { unscopedDb } from "@/lib/db";
import {
  careLog,
  notes,
  photos,
  plants,
  rooms,
  schedules,
  settings,
  species,
  tasks,
  type Schedule,
  type Photo,
  type Settings,
} from "@/db/schema";
import { endOfDay, startOfDay } from "date-fns";
import { agenda, computeHealthScore } from "@/lib/schedule";
import { plantCover } from "./plant-columns";
import { requireUserId } from "@/lib/tenant";

// Current wall-clock time, read here (outside any React component module) so
// server components can obtain "now" without tripping the render-purity lint
// that flags a direct `Date.now()` call during render.
export function nowMs(): number {
  return Date.now();
}

export type PlantSort = "due" | "recent" | "nickname" | "health" | "oldest" | "lastUpdated";

// At-a-glance care status for a single plant card: the most-urgent enabled
// schedule or open one-off. `nextDueAt`/`nextTaskType` describe the earliest (or
// overdue) task; `overdue` is true when that task's garden day has ended.
// All-null + overdue:false means nothing is scheduled.
export type PlantCareStatus = {
  nextDueAt: number | null;
  nextTaskType: string | null;
  taskLabel: string | null;
  overdue: boolean;
};

const NO_CARE: PlantCareStatus = {
  nextDueAt: null,
  nextTaskType: null,
  taskLabel: null,
  overdue: false,
};

// One query for the whole grid. Both sides check the child owner as well
// as the plant, so unresolved legacy rows stay out of every garden.
async function careStatusByPlant(
  userId: string,
  plantIds: string[],
  now: number,
): Promise<Map<string, PlantCareStatus>> {
  const result = new Map<string, PlantCareStatus>();
  if (plantIds.length === 0) return result;

  const recurring = unscopedDb
    .select({
      plantId: schedules.plantId,
      dueAt: schedules.nextDueAt,
      taskType: sql<string>`${schedules.taskType}`.as("kind"),
      taskLabel: schedules.customLabel,
    })
    .from(schedules)
    .where(
      and(eq(schedules.userId, userId), eq(schedules.enabled, true), inArray(schedules.plantId, plantIds)),
    );
  const singles = unscopedDb
    .select({
      plantId: tasks.plantId,
      dueAt: tasks.dueAt,
      taskType: sql<string>`'custom'`.as("kind"),
      taskLabel: sql<string | null>`${tasks.title}`.as("task_title"),
    })
    .from(tasks)
    .where(and(eq(tasks.userId, userId), isNull(tasks.completedAt), inArray(tasks.plantId, plantIds)));
  const work = recurring.unionAll(singles).as("work");
  const rows = await unscopedDb
    .selectDistinctOn([work.plantId], {
      plantId: work.plantId,
      dueAt: work.dueAt,
      taskType: work.taskType,
      taskLabel: work.taskLabel,
    })
    .from(work)
    .innerJoin(plants, eq(plants.id, work.plantId))
    .where(and(eq(plants.userId, userId), isNull(plants.archivedAt)))
    .orderBy(work.plantId, work.dueAt, work.taskType);
  const today = startOfDay(now).getTime();
  for (const r of rows) {
    result.set(r.plantId, {
      nextDueAt: r.dueAt,
      nextTaskType: r.taskType,
      taskLabel: r.taskLabel,
      overdue: r.dueAt < today,
    });
  }
  return result;
}

export type GardenRow = Awaited<ReturnType<typeof listPlants>>[number];

export async function listPlants(opts?: {
  search?: string;
  archived?: boolean;
  roomId?: string;
  sort?: PlantSort;
}) {
  const userId = await requireUserId();
  const conditions = [eq(plants.userId, userId)];
  if (!opts?.archived) conditions.push(isNull(plants.archivedAt));
  else conditions.push(isNotNull(plants.archivedAt));
  if (opts?.roomId)
    conditions.push(opts.roomId === "unassigned" ? isNull(plants.roomId) : eq(plants.roomId, opts.roomId));
  if (opts?.search && opts.search.trim()) {
    // The search box takes literal text, including SQL wildcard characters.
    const q = `%${opts.search.trim().replace(/[\\%_]/g, "\\$&")}%`;
    // Case-insensitive (ilike) across the plant + its joined species/room, so
    // searching by species or room name works as the placeholder promises.
    const m = or(
      ilike(plants.nickname, q),
      ilike(plants.notes, q),
      ilike(species.commonName, q),
      ilike(species.canonicalName, q),
      ilike(rooms.name, q),
    );
    if (m) conditions.push(m);
  }
  const sort = opts?.sort ?? "lastUpdated";
  const orderBy =
    sort === "recent"
      ? desc(plants.createdAt)
      : sort === "oldest"
        ? plants.createdAt
        : sort === "nickname"
          ? plants.nickname
          : sort === "health"
            ? desc(plants.healthScore)
            : desc(plants.updatedAt);

  const rows = await unscopedDb
    .select({
      plant: {
        ...plantCover,
        healthScore: plants.healthScore,
        updatedAt: plants.updatedAt,
        archivedAt: plants.archivedAt,
      },
      species: {
        canonicalName: species.canonicalName,
        commonName: species.commonName,
        toxicity: species.toxicity,
      },
      room: { id: rooms.id, name: rooms.name },
    })
    .from(plants)
    .leftJoin(species, eq(species.id, plants.speciesId))
    .leftJoin(rooms, and(eq(rooms.id, plants.roomId), eq(rooms.userId, plants.userId)))
    .where(and(...conditions))
    .orderBy(orderBy, asc(plants.id));

  const care = opts?.archived
    ? null
    : await careStatusByPlant(
        userId,
        rows.map((r) => r.plant.id),
        nowMs(),
      );
  return rows.map((r) => ({
    ...r,
    care: care?.get(r.plant.id) ?? NO_CARE,
  }));
}

export async function countPlants(): Promise<{ active: number; archived: number }> {
  const userId = await requireUserId();
  const [{ total, archived }] = await unscopedDb
    .select({ total: count(), archived: count(plants.archivedAt) })
    .from(plants)
    .where(eq(plants.userId, userId));
  return { active: total - archived, archived };
}

// The Calendar already has the month's agenda. Its picker only needs names and rooms.
export async function listCalendarPlants() {
  const owner = await requireUserId();
  return unscopedDb
    .select({ id: plants.id, nickname: plants.nickname, room: rooms.name })
    .from(plants)
    .leftJoin(rooms, and(eq(rooms.id, plants.roomId), eq(rooms.userId, owner)))
    .where(and(eq(plants.userId, owner), isNull(plants.archivedAt)))
    .orderBy(desc(plants.createdAt), asc(plants.id));
}

export async function getPlantChildren(
  plantId: string,
): Promise<{ id: string; nickname: string; propagationStage: string | null }[]> {
  const userId = await requireUserId();
  return unscopedDb
    .select({
      id: plants.id,
      nickname: plants.nickname,
      propagationStage: plants.propagationStage,
    })
    .from(plants)
    .where(and(eq(plants.parentPlantId, plantId), eq(plants.userId, userId)))
    .orderBy(plants.createdAt);
}

// Reuse this owner-scoped lookup for metadata and content within one render.
export const getPlant = cache(async (id: string) => {
  const userId = await requireUserId();
  const rows = await unscopedDb
    .select({ plant: plants, species, room: rooms })
    .from(plants)
    .leftJoin(species, eq(species.id, plants.speciesId))
    .leftJoin(rooms, and(eq(rooms.id, plants.roomId), eq(rooms.userId, plants.userId)))
    .where(and(eq(plants.id, id), eq(plants.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
});

// A historical child row can have a different owner from its parent.
// Both ends must belong to this account, even when a helper is called alone.
function ownsPlant(userId: string, plantId: string) {
  return exists(
    unscopedDb
      .select({ id: plants.id })
      .from(plants)
      .where(and(eq(plants.id, plantId), eq(plants.userId, userId))),
  );
}

export async function getPlantPhotos(plantId: string): Promise<Photo[]> {
  const userId = await requireUserId();
  return unscopedDb
    .select()
    .from(photos)
    .where(and(eq(photos.plantId, plantId), eq(photos.userId, userId), ownsPlant(userId, plantId)))
    .orderBy(desc(photos.takenAt));
}

export async function getPlantTimeline(plantId: string, limit = 100) {
  const userId = await requireUserId();
  const [log, noteRows] = await Promise.all([
    unscopedDb
      .select()
      .from(careLog)
      .where(and(eq(careLog.plantId, plantId), eq(careLog.userId, userId), ownsPlant(userId, plantId)))
      .orderBy(desc(careLog.occurredAt))
      .limit(limit),
    unscopedDb
      .select()
      .from(notes)
      .where(and(eq(notes.plantId, plantId), eq(notes.userId, userId), ownsPlant(userId, plantId)))
      .orderBy(desc(notes.occurredAt))
      .limit(limit),
  ]);
  const noteCount =
    noteRows.length < limit
      ? noteRows.length
      : await unscopedDb.$count(
          notes,
          and(eq(notes.plantId, plantId), eq(notes.userId, userId), ownsPlant(userId, plantId)),
        );
  return { careLog: log, notes: noteRows, noteCount };
}

export async function getPlantSchedules(plantId: string): Promise<Schedule[]> {
  const userId = await requireUserId();
  return unscopedDb
    .select()
    .from(schedules)
    .where(and(eq(schedules.plantId, plantId), eq(schedules.userId, userId), ownsPlant(userId, plantId)))
    .orderBy(asc(schedules.nextDueAt));
}

export async function getCustomTasks(plantId: string) {
  const userId = await requireUserId();
  return unscopedDb
    .select()
    .from(tasks)
    .where(and(eq(tasks.plantId, plantId), eq(tasks.userId, userId), ownsPlant(userId, plantId)))
    .orderBy(asc(tasks.dueAt));
}

// Activity is queried independently of open work. A completed one-off is
// still a task, never a synthetic recurring care log. The revision join is
// advisory for the UI; removeCare rechecks it transactionally on every Undo.
export async function getCareActivity(first: number, last: number) {
  const owner = await requireUserId();
  const active = and(eq(plants.userId, owner), isNull(plants.archivedAt));
  const [logs, singles] = await Promise.all([
    unscopedDb
      .select({
        id: careLog.id,
        plant: plantCover,
        taskType: careLog.taskType,
        action: careLog.action,
        at: careLog.occurredAt,
        prior: careLog.priorNextDueAt,
        current: schedules.revision,
        next: schedules.nextDueAt,
        label: schedules.customLabel,
        scheduleId: careLog.scheduleId,
      })
      .from(careLog)
      .innerJoin(plants, eq(plants.id, careLog.plantId))
      .leftJoin(
        schedules,
        and(
          eq(schedules.id, careLog.scheduleId),
          eq(schedules.plantId, plants.id),
          eq(schedules.userId, owner),
          eq(schedules.taskType, careLog.taskType),
          eq(schedules.revision, careLog.appliedRevision),
        ),
      )
      .where(and(active, eq(careLog.userId, owner), between(careLog.occurredAt, first, last))),
    unscopedDb
      .select({ id: tasks.id, plant: plantCover, label: tasks.title, at: tasks.completedAt })
      .from(tasks)
      .innerJoin(plants, eq(plants.id, tasks.plantId))
      .where(and(active, eq(tasks.userId, owner), between(tasks.completedAt, first, last))),
  ]);
  return [
    ...logs.map(({ current, prior, ...entry }) => ({
      ...entry,
      oneOff: false,
      reversible: current != null && prior != null,
    })),
    ...singles.flatMap(({ at, ...entry }) =>
      at == null
        ? []
        : [
            {
              ...entry,
              at,
              action: "done" as const,
              oneOff: true,
              reversible: true,
              taskType: "custom" as const,
              next: null,
              scheduleId: null,
            },
          ],
    ),
  ].sort((a, b) => b.at - a.at);
}

export type CareActivity = Awaited<ReturnType<typeof getCareActivity>>[number];

export async function getTodayData(now = Date.now()) {
  const userId = await requireUserId();
  // "Today" = everything due up to the end of the current day, so a task due
  // later today (e.g. in 4h) shows under Today, not buried in Upcoming. Overdue
  // is still measured from `now`. Upcoming then starts tomorrow.
  const endToday = endOfDay(new Date(now)).getTime();
  const horizon = new Date(endToday);
  horizon.setDate(horizon.getDate() + 7);
  return agenda(userId, now, endToday, horizon.getTime());
}

// Recompute the health score at most once every 6h. Skips the DB write
// on every page view, which used to fire on every navigation to the
// plant detail page.
const HEALTH_SCORE_TTL_MS = 6 * 60 * 60 * 1000;

export async function refreshHealthScore(plantId: string): Promise<number> {
  const userId = await requireUserId();
  const [row] = await unscopedDb
    .select({
      healthScore: plants.healthScore,
      healthScoreUpdatedAt: plants.healthScoreUpdatedAt,
    })
    .from(plants)
    .where(and(eq(plants.id, plantId), eq(plants.userId, userId)))
    .limit(1);
  if (!row) return 80;

  const fresh =
    row.healthScoreUpdatedAt != null && Date.now() - row.healthScoreUpdatedAt < HEALTH_SCORE_TTL_MS;
  if (fresh) return row.healthScore ?? 80;

  const score = await computeHealthScore(plantId, userId);
  await unscopedDb
    .update(plants)
    .set({
      healthScore: score,
      healthScoreUpdatedAt: Date.now(),
      updatedAt: Date.now(),
    })
    .where(and(eq(plants.id, plantId), eq(plants.userId, userId)));
  return score;
}

// Share one settings lookup within a React render only. The unique owner index
// still arbitrates concurrent first access across requests and processes.
export const getOrCreateUserSettings = cache(async (userId: string): Promise<Settings> => {
  const [existing] = await unscopedDb.select().from(settings).where(eq(settings.userId, userId)).limit(1);
  if (existing) return existing;

  const [created] = await unscopedDb
    .insert(settings)
    .values({ id: crypto.randomUUID(), userId })
    .onConflictDoNothing({ target: settings.userId })
    .returning();
  if (created) return created;
  // A concurrent insert won. Read again with a fresh statement snapshot.
  const [winner] = await unscopedDb.select().from(settings).where(eq(settings.userId, userId));
  if (!winner) throw new Error("Settings disappeared after creation");
  return winner;
});
