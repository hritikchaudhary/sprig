import "server-only";
import { addDays, endOfDay, format } from "date-fns";
import { and, eq, gte, lte, lt, isNull } from "drizzle-orm";
import { unscopedDb } from "@/lib/db";
import {
  auditLog,
  notificationsSent,
  settings as settingsTable,
  tasks as tasksTable,
  plants,
  type Settings,
} from "@/db/schema";
import { user } from "@/db/auth-schema";
import { agenda, dueTasks, ONE_DAY } from "./schedule";
import { type NtfyAction, type NtfyOptions } from "./ntfy";
import { notifyUser } from "./notify";
import { isSingleUser } from "./mode";
import { readImplicitOwner } from "./implicit-owner";
import { signActionToken } from "@/lib/authGuard";

const TASK_EMOJI: Record<string, string> = {
  water: "droplet",
  fertilize: "seedling",
  repot: "shovel",
  prune: "scissors",
  mist: "fog",
  rotate: "leftwards_arrow_with_hook",
  dust: "broom",
  photo: "camera",
  custom: "bell",
};

// Both scheduler backends tick on quarter hours. Check elapsed minutes so
// midnight and a DST transition do not silently shift a configured civil day.
// A skipped wall-clock minute does not exist. The delivery marker prevents
// duplicates in the repeated autumn hour.
export function scheduledMinute(at: string, now: Date): Date | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(at)) return null;
  const [hour, minute] = at.split(":").map(Number);
  const tick = Math.floor(now.getTime() / 60_000) * 60_000;
  for (let back = 0; back < 15; back++) {
    const time = new Date(tick - back * 60_000);
    if (time.getHours() === hour && time.getMinutes() === minute) return time;
  }
  return null;
}

function isQuiet(s: Settings, now: number) {
  return !!(
    s.quietHoursStart &&
    s.quietHoursEnd &&
    inQuietHours(s.quietHoursStart, s.quietHoursEnd, new Date(now))
  );
}

export function inQuietHours(quietStart: string, quietEnd: string, now = new Date()): boolean {
  const [sh, sm] = quietStart.split(":").map(Number);
  const [eh, em] = quietEnd.split(":").map(Number);
  const cur = now.getHours() * 60 + now.getMinutes();
  const start = (sh ?? 22) * 60 + (sm ?? 0);
  const end = (eh ?? 8) * 60 + (em ?? 0);
  if (start === end) return false;
  return start > end ? cur >= start || cur < end : cur >= start && cur < end;
}

function appOrigin() {
  return (
    process.env.NEXT_PUBLIC_APP_ORIGIN?.trim() || process.env.PLANTS_ORIGIN?.trim() || "http://localhost:3000"
  );
}

type Delivery = {
  userId: string;
  plantId: string | null;
  taskType: string | null;
  dueBucket: string;
  kind: "reminder" | "digest" | "weekly" | "custom";
};

// A nullable plant or task in the legacy unique index does not prevent two
// digest rows. Serialize only the short check and insert for this garden.
// Release the lock before any network call or background model request.
async function reserve(delivery: Delivery) {
  return unscopedDb.transaction(async (tx) => {
    const [owner] = await tx
      .select({ id: settingsTable.id })
      .from(settingsTable)
      .where(eq(settingsTable.userId, delivery.userId))
      .for("update");
    if (!owner) return null;
    const [prior] = await tx
      .select({ id: notificationsSent.id })
      .from(notificationsSent)
      .where(
        and(
          eq(notificationsSent.userId, delivery.userId),
          eq(notificationsSent.dueBucket, delivery.dueBucket),
          eq(notificationsSent.kind, delivery.kind),
          delivery.plantId
            ? eq(notificationsSent.plantId, delivery.plantId)
            : isNull(notificationsSent.plantId),
          delivery.taskType
            ? eq(notificationsSent.taskType, delivery.taskType)
            : isNull(notificationsSent.taskType),
        ),
      )
      .limit(1);
    if (prior) return null;
    const [marker] = await tx
      .insert(notificationsSent)
      .values({ ...delivery, sentAt: Date.now() })
      .onConflictDoNothing()
      .returning({ id: notificationsSent.id });
    return marker?.id ?? null;
  });
}

async function deliverOnce(delivery: Delivery, notification: NtfyOptions) {
  const id = await reserve(delivery);
  if (!id) return false;
  const sent = await notifyUser(delivery.userId, notification);
  // A definitive failure on every channel may be retried on the next tick.
  // Leave uncertain deliveries reserved to avoid duplicate notifications.
  if (!sent)
    await unscopedDb
      .delete(notificationsSent)
      .where(and(eq(notificationsSent.id, id), eq(notificationsSent.userId, delivery.userId)));
  return sent;
}

function snoozeActions(
  userId: string,
  plantId: string,
  taskType: string,
  scheduleId: string,
  revision: string,
): NtfyAction[] {
  const origin = appOrigin();
  const make = (days: number, label: string): NtfyAction | null => {
    // Embed a signed, single-purpose action token — NEVER the raw shared
    // secret. The token carries the authoritative {userId, plantId, taskType,
    // days} so the snooze endpoint can confirm tenant ownership.
    const token = signActionToken({ userId, plantId, taskType, days, scheduleId, revision });
    if (!token) return null; // no secret configured → omit the action
    return {
      action: "http",
      label,
      url: `${origin}/api/cron/snooze`,
      method: "POST",
      body: JSON.stringify({ token }),
      clear: true,
    };
  };
  return [make(1, "Snooze 1d"), make(3, "Snooze 3d")].filter((a): a is NtfyAction => a !== null);
}

// Per-user settings — the tenant whose notifications we're processing. Returns
// undefined when the user has not created a settings row yet (we skip them).
async function getUserSettings(userId: string): Promise<Settings | undefined> {
  const [row] = await unscopedDb
    .select()
    .from(settingsTable)
    .where(eq(settingsTable.userId, userId))
    .limit(1);
  return row;
}

export async function tickReminders(
  userId: string,
  s: Settings,
  now = Date.now(),
): Promise<{
  sent: number;
  skipped: number;
}> {
  if (!s.onboardedAt) return { sent: 0, skipped: 0 };
  if (
    s.quietHoursStart &&
    s.quietHoursEnd &&
    inQuietHours(s.quietHoursStart, s.quietHoursEnd, new Date(now))
  ) {
    return { sent: 0, skipped: 0 };
  }

  const due = await dueTasks(now, userId);
  let sent = 0;
  const dueBucket = format(new Date(now), "yyyy-MM-dd");

  for (const item of due) {
    const taskType = item.schedule.taskType;
    const enabledMap: Record<string, boolean | null | undefined> = {
      water: s.notifyWater,
      fertilize: s.notifyFertilize,
      repot: s.notifyRepot,
      prune: s.notifyPrune,
      mist: s.notifyMist,
      rotate: s.notifyRotate,
      dust: s.notifyDust,
      photo: s.notifyPhoto,
      custom: s.notifyCustom,
    };
    if (enabledMap[taskType] === false) continue;

    const title = `${item.plant.emoji ?? "🪴"} ${item.plant.nickname}`;
    const verbMap: Record<string, string> = {
      water: "needs water",
      fertilize: "needs fertilizer",
      repot: "is due for repotting",
      prune: "needs pruning",
      mist: "needs misting",
      rotate: "needs rotating",
      dust: "needs dusting",
      photo: "is ready for a progress photo",
      custom: item.schedule.customLabel ?? "has a custom task",
    };
    const body = verbMap[taskType] ?? "has a due task";

    const ok = await deliverOnce(
      {
        userId,
        plantId: item.plant.id,
        dueBucket,
        kind: "reminder",
        taskType: taskType === "custom" ? "custom:" + item.schedule.id : taskType,
      },
      {
        notificationTag: "care-" + item.schedule.id,
        title,
        message: body,
        tags: [TASK_EMOJI[taskType] ?? "bell"],
        priority: 3,
        clickUrl: `${appOrigin()}/plants/${item.plant.id}`,
        actions: snoozeActions(userId, item.plant.id, taskType, item.schedule.id, item.schedule.revision),
      },
    );
    if (ok) sent++;
  }
  return { sent, skipped: due.length - sent };
}

export async function tickDigest(userId: string, s: Settings, now = Date.now()): Promise<boolean> {
  if (isQuiet(s, now)) return false;
  if (!s.onboardedAt || !s.digestEnabled || !s.digestAt) return false;
  const scheduled = scheduledMinute(s.digestAt, new Date(now));
  if (!scheduled || isQuiet(s, scheduled.getTime())) return false;
  const dueBucket = format(scheduled, "yyyy-MM-dd");
  const end = endOfDay(scheduled).getTime();
  const { due } = await agenda(userId, now, end, end);
  if (due.length === 0) return false;

  const counts = due.reduce<Record<string, number>>((acc, d) => {
    acc[d.schedule.taskType] = (acc[d.schedule.taskType] ?? 0) + 1;
    return acc;
  }, {});
  const summary = Object.entries(counts)
    .map(([k, n]) => `${n} ${k}`)
    .join(", ");

  return deliverOnce(
    { userId, plantId: null, taskType: null, dueBucket, kind: "digest" },
    {
      title: "Sprig — today",
      message: `Due today: ${summary}`,
      tags: ["sunrise"],
      priority: 3,
      clickUrl: `${appOrigin()}/`,
    },
  );
}

export async function tickWeeklyDigest(userId: string, s: Settings, now = Date.now()): Promise<boolean> {
  if (isQuiet(s, now)) return false;
  if (!s.onboardedAt || !s.weeklyDigestEnabled) return false;
  const d = scheduledMinute("18:00", new Date(now));
  if (!d || d.getDay() !== 0 || isQuiet(s, d.getTime())) return false;

  const weekBucket = format(d, "RRRR-'W'II");
  const { upcoming } = await agenda(userId, now, now, addDays(now, 7).getTime(), now + 1);
  return deliverOnce(
    { userId, plantId: null, taskType: null, dueBucket: weekBucket, kind: "weekly" },
    {
      title: "Sprig — week ahead",
      message: `${upcoming.length} tasks coming up next 7 days`,
      tags: ["calendar"],
      clickUrl: `${appOrigin()}/calendar`,
    },
  );
}

export async function tickCustomTasks(userId: string, s: Settings, now = Date.now()): Promise<number> {
  if (isQuiet(s, now)) return 0;
  if (!s.onboardedAt || s.notifyCustom === false) return 0;
  const due = await unscopedDb
    .select({
      task: { id: tasksTable.id, title: tasksTable.title, body: tasksTable.body },
      plant: { id: plants.id, nickname: plants.nickname, emoji: plants.emoji },
    })
    .from(tasksTable)
    .innerJoin(plants, eq(plants.id, tasksTable.plantId))
    .where(
      and(
        eq(plants.userId, userId),
        eq(tasksTable.userId, userId),
        isNull(plants.archivedAt),
        isNull(tasksTable.completedAt),
        lte(tasksTable.dueAt, now),
        gte(tasksTable.dueAt, now - 7 * ONE_DAY),
      ),
    );
  let sent = 0;
  const dueBucket = format(new Date(now), "yyyy-MM-dd");
  for (const item of due) {
    const ok = await deliverOnce(
      {
        userId,
        plantId: item.plant.id,
        taskType: "custom:" + item.task.id,
        dueBucket,
        kind: "custom",
      },
      {
        notificationTag: "task-" + item.task.id,
        title: `${item.plant.emoji ?? "🪴"} ${item.plant.nickname}: ${item.task.title}`,
        message: item.task.body ?? "Custom task due",
        tags: ["bell"],
        clickUrl: `${appOrigin()}/plants/${item.plant.id}`,
      },
    );
    if (ok) sent++;
  }
  return sent;
}

export async function tickAutoOptimize(
  userId: string,
  s: Settings,
  now = Date.now(),
): Promise<{
  ran: boolean;
  total: number;
  changed: number;
}> {
  if (!s.onboardedAt || !s.autoOptimizeEnabled || !s.aiEnabled) return { ran: false, total: 0, changed: 0 };
  const targetDay = s.autoOptimizeDay ?? 0;
  const targetAt = s.autoOptimizeAt ?? "09:00";
  const d = scheduledMinute(targetAt, new Date(now));
  if (!d || d.getDay() !== targetDay) return { ran: false, total: 0, changed: 0 };

  // Dedup on a dedicated auto-optimize marker (distinct from the weekly digest
  // so the two don't clobber each other). Mark BEFORE running so a transient
  // failure can't trigger a second optimize pass in the same window; an
  // already-marked week exits early.
  const weekBucket = format(d, "RRRR-'W'II");
  const optimizeTaskType = "auto-optimize";
  const marker = await reserve({
    userId,
    plantId: null,
    taskType: optimizeTaskType,
    dueBucket: weekBucket,
    kind: "weekly",
  });
  if (!marker) return { ran: false, total: 0, changed: 0 };

  const { optimizeAllPlants } = await import("@/lib/optimization");
  const result = await optimizeAllPlants(userId);
  if (result.changed > 0 && !isQuiet(s, now)) {
    await notifyUser(userId, {
      title: "Sprig — schedules tuned",
      message: `Adjusted ${result.changed} of ${result.total} plants. See each plant’s Timeline for details.`,
      tags: ["sparkles"],
      clickUrl: `${appOrigin()}/`,
    });
  }
  return { ran: true, total: result.total, changed: result.changed };
}

// Prune audit_log + notifications_sent rows older than 90 days. Runs once
// per day at the top of any tick whose hour is 04 (server local time) and
// minute < 15. Tiny cost; bounds DB growth. System-wide (not per-user).
async function tickPruneOldRows(now = Date.now()): Promise<{ pruned: number }> {
  const d = new Date(now);
  if (d.getHours() !== 4) return { pruned: 0 };
  if (d.getMinutes() >= 15) return { pruned: 0 };
  const cutoff = now - 90 * ONE_DAY;
  const auditDel = await unscopedDb.delete(auditLog).where(lt(auditLog.createdAt, cutoff));
  const notifDel = await unscopedDb.delete(notificationsSent).where(lt(notificationsSent.sentAt, cutoff));
  // node-postgres returns { rowCount: number | null } on update/delete
  const total = (auditDel.rowCount ?? 0) + (notifDel.rowCount ?? 0);
  return { pruned: total };
}

export async function runTick(now = Date.now()) {
  // Multi-tenant: load every user and process THEIR settings + due tasks
  // independently. A user with no settings row is skipped (not yet onboarded).
  const single = isSingleUser();
  const owner = single ? await readImplicitOwner() : null;
  const users = single ? (owner ? [{ id: owner }] : []) : await unscopedDb.select({ id: user.id }).from(user);

  let remindersSent = 0;
  let remindersSkipped = 0;
  let digestCount = 0;
  let weeklyCount = 0;
  let customCount = 0;
  let optimizeRan = false;
  let optimizeTotal = 0;
  let optimizeChanged = 0;

  for (const u of users) {
    const s = await getUserSettings(u.id);
    if (!s) continue;

    const [reminders, digest, weekly, custom, optimize] = await Promise.all([
      tickReminders(u.id, s, now),
      tickDigest(u.id, s, now),
      tickWeeklyDigest(u.id, s, now),
      tickCustomTasks(u.id, s, now),
      tickAutoOptimize(u.id, s, now),
    ]);

    remindersSent += reminders.sent;
    remindersSkipped += reminders.skipped;
    if (digest) digestCount++;
    if (weekly) weeklyCount++;
    customCount += custom;
    if (optimize.ran) {
      optimizeRan = true;
      optimizeTotal += optimize.total;
      optimizeChanged += optimize.changed;
    }
  }

  // System-wide maintenance — runs once per tick, independent of users.
  const prune = await tickPruneOldRows(now);

  return {
    reminders: { sent: remindersSent, skipped: remindersSkipped },
    digest: digestCount > 0,
    weekly: weeklyCount > 0,
    custom: customCount,
    optimize: { ran: optimizeRan, total: optimizeTotal, changed: optimizeChanged },
    prune,
    ranAt: now,
  };
}
