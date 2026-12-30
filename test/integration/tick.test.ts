import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { user } from "@/db/auth-schema";
import { notificationsSent, plants, schedules, settings, tasks, type Settings } from "@/db/schema";
import { unscopedDb as db } from "@/lib/db";
import {
  tickReminders,
  tickDigest,
  tickWeeklyDigest,
  tickCustomTasks,
  tickAutoOptimize,
} from "@/lib/scheduler";
import type { NtfyOptions } from "@/lib/ntfy";

const { send, optimize } = vi.hoisted(() => ({ send: vi.fn(), optimize: vi.fn() }));
vi.mock("@/lib/notify", () => ({ notifyUser: send }));
vi.mock("@/lib/optimization", () => ({ optimizeAllPlants: optimize }));

describe.runIf(process.env.TEST_DATABASE_URL)("scheduled care delivery", () => {
  const owner = crypto.randomUUID(),
    plantId = crypto.randomUUID();
  const now = new Date(2026, 5, 7, 18, 0).getTime();
  let prefs: Settings;
  const markers = () => db.select().from(notificationsSent).where(eq(notificationsSent.userId, owner));
  beforeEach(async () => {
    send.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
      return true;
    });
    optimize.mockResolvedValue({ total: 1, changed: 0, errors: 0 });
    await db.insert(user).values({ id: owner, email: owner + "@example.test", name: "Gardener" });
    await db.insert(plants).values({ id: plantId, userId: owner, nickname: "Moss" });
    [prefs] = await db
      .insert(settings)
      .values({
        userId: owner,
        onboardedAt: 1,
        digestAt: "17:57",
        aiEnabled: true,
        autoOptimizeEnabled: true,
        autoOptimizeDay: 0,
        autoOptimizeAt: "17:59",
      })
      .returning();
  });
  afterEach(async () => {
    await db.delete(user).where(eq(user.id, owner));
    send.mockReset();
    optimize.mockReset();
  });
  it("concurrent ticks claim each digest, one-off, schedule and auto-tuning pass just once", async () => {
    await db
      .insert(schedules)
      .values({ userId: owner, plantId, taskType: "water", intervalDays: 3, nextDueAt: now });
    await db.insert(tasks).values({
      userId: owner,
      plantId,
      title: "Move pot",
      body: "Use the shady shelf.",
      dueAt: now,
    });
    const run = () =>
      Promise.all([
        tickReminders(owner, prefs, now),
        tickCustomTasks(owner, prefs, now),
        tickDigest(owner, prefs, now),
        tickWeeklyDigest(owner, prefs, now),
        tickAutoOptimize(owner, prefs, now),
      ]);
    await Promise.all([run(), run(), run()]);
    expect(send).toHaveBeenCalledTimes(4);
    expect(send.mock.calls.map((call) => call[1].message)).toContain("Use the shady shelf.");
    expect(optimize).toHaveBeenCalledTimes(1);
    expect(optimize).toHaveBeenCalledWith(owner);
    const entries = await markers();
    expect(entries.map((entry) => entry.kind).sort()).toEqual([
      "custom",
      "digest",
      "reminder",
      "weekly",
      "weekly",
    ]);
  });
  it("releases a failed delivery for retry and never resends a success", async () => {
    await db.insert(tasks).values({ userId: owner, plantId, title: "Check roots", dueAt: now });
    send.mockResolvedValueOnce(false);
    expect(await tickDigest(owner, prefs, now)).toBe(false);
    expect(await markers()).toHaveLength(0);
    expect(await tickDigest(owner, prefs, now)).toBe(true);
    expect(await tickDigest(owner, prefs, now)).toBe(false);
    expect(send).toHaveBeenCalledTimes(2);
    expect(await markers()).toHaveLength(1);
  });
  it("honors quiet hours and task choices while keeping two custom schedules distinct", async () => {
    const common = { plantId, userId: owner, intervalDays: 7, nextDueAt: now };
    await db.insert(schedules).values([
      { ...common, taskType: "dust" },
      { ...common, taskType: "water", nextDueAt: now + 1000 },
      { ...common, taskType: "custom", customLabel: "Stake" },
      { ...common, taskType: "custom", customLabel: "Measure" },
    ]);
    const choices = { ...prefs, notifyDust: false };
    await tickReminders(owner, { ...choices, quietHoursStart: "17:59", quietHoursEnd: "08:00" }, now);
    expect(send).not.toHaveBeenCalled();
    expect((await tickReminders(owner, choices, now)).sent).toBe(2);
    const payloads = send.mock.calls.map((call) => call[1] as NtfyOptions);
    expect(payloads.map((item) => item.message).sort()).toEqual(["Measure", "Stake"]);
    expect(new Set(payloads.map((item) => item.notificationTag)).size).toBe(2);
    expect((await tickReminders(owner, choices, now + 1000)).sent).toBe(1);
    await db.update(plants).set({ archivedAt: now }).where(eq(plants.id, plantId));
    expect((await tickReminders(owner, prefs, now + 86400000)).sent).toBe(0);
  });
});
