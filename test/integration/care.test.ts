import { findGardenPlants } from "@/lib/actions/finder";
import { addNote } from "@/lib/actions/notes";
import { deleteRoom } from "@/lib/actions/rooms";
import { deletePhoto } from "@/lib/actions/photos";
import { toggleSchedule, deleteSchedule, upsertSchedule } from "@/lib/actions/schedules";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { user } from "@/db/auth-schema";
import { notes, photos, rooms, plants, careLog, schedules, settings, species, tasks } from "@/db/schema";
import { unscopedDb as db } from "@/lib/db";
import { updateSettings } from "@/lib/actions/settings";
import {
  archivePlant,
  restorePlant,
  deletePlant,
  updatePlant,
  createPlant,
  deleteCareLogEntry,
  logCareAction,
  undoCare,
} from "@/lib/actions/plants";
import { addToWishlist, promoteToGarden, listWishlist, removeFromWishlist } from "@/lib/actions/wishlist";
import { propagateFrom, advancePropagation } from "@/lib/actions/propagation";
import {
  refreshHealthScore,
  getOrCreateUserSettings,
  getPlantSchedules,
  getTodayData,
  countPlants,
  listCalendarPlants,
  getCareActivity,
  listPlants,
} from "@/lib/queries";
import { completeTask, undoTask, createTask, deleteTask } from "@/lib/actions/tasks";
import { signActionToken } from "@/lib/authGuard";
import { POST as snoozeReminder } from "@/app/api/cron/snooze/route";
import { getWeatherSummary } from "@/lib/weather";
import { addDays } from "date-fns";
import { agenda } from "@/lib/schedule";
import { generateCareProfile } from "@/lib/ai/callSites";

async function unwrap<T>(response: Promise<import("@/lib/result").Result<T>>) {
  const result = await response;
  if (!result.ok) throw Error(result.error);
  return result.data;
}
const a = crypto.randomUUID(),
  b = crypto.randomUUID();
let owner: string = a;
vi.mock("@/lib/weather", () => ({ getWeatherSummary: vi.fn(async () => null), humidityFactor: () => 1 }));
vi.mock("@/lib/tenant", () => ({ requireUserId: async () => owner }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/ai/callSites", () => ({ generateCareProfile: vi.fn() }));

describe.runIf(process.env.TEST_DATABASE_URL)("garden care", () => {
  beforeAll(async () => {
    await db.insert(user).values([a, b].map((id) => ({ id, name: "Test", email: id + "@example.test" })));
  });
  afterAll(async () => {
    await db.delete(user).where(inArray(user.id, [a, b]));
    await db.delete(species).where(inArray(species.canonicalName, [a, b]));
  });
  it("creates exactly one settings row under concurrent first access", async () => {
    const rows = await Promise.all(Array.from({ length: 20 }, () => getOrCreateUserSettings(a)));
    expect(new Set(rows.map((r) => r.id)).size).toBe(1);
  });
  it("plans real garden dates and refuses impossible, duplicate, stale and foreign changes", async () => {
    const plantId = crypto.randomUUID();
    await db.insert(plants).values({ id: plantId, userId: a, nickname: "Juniper" });
    const input = { plantId, taskType: "water" as const, intervalDays: 6, nextDate: "2028-02-29" };
    try {
      expect((await upsertSchedule({ ...input, nextDate: "2027-02-29" })).ok).toBe(false);
      expect(await getPlantSchedules(plantId)).toEqual([]);
      const created = await unwrap(upsertSchedule(input));
      expect(created.nextDueAt).toBe(new Date(2028, 1, 29, 12).getTime());
      expect((await upsertSchedule(input)).ok).toBe(false);
      const edit = { ...input, scheduleId: created.id, revision: created.revision, nextDate: "2029-01-31" };
      owner = b;
      expect((await upsertSchedule(edit)).ok).toBe(false);
      owner = a;
      expect((await upsertSchedule({ ...edit, nextDate: "2029-01-32" })).ok).toBe(false);
      expect(await getPlantSchedules(plantId)).toEqual([created]);
      const updated = await unwrap(upsertSchedule(edit));
      expect(updated.nextDueAt).toBe(new Date(2029, 0, 31, 12).getTime());
      expect((await upsertSchedule({ ...edit, nextDate: "2029-02-28" })).ok).toBe(false);
      expect(await getPlantSchedules(plantId)).toEqual([updated]);
    } finally {
      owner = a;
      await db.delete(plants).where(eq(plants.id, plantId));
    }
  });
  it("shows only this garden's activity and keeps independent Undo identities after reload", async () => {
    const id = crypto.randomUUID();
    await db.insert(plants).values({ id, userId: a, nickname: "Sycamore" });
    try {
      const first = Date.now() - 1000;
      const [schedule] = await db
        .insert(schedules)
        .values({
          plantId: id,
          userId: a,
          taskType: "rotate",
          intervalDays: 7,
          nextDueAt: first,
        })
        .returning();
      const task = await unwrap(
        createTask({ plantId: id, title: "Check for new shoots", day: "2026-12-30" }),
      );
      const result = await unwrap(
        logCareAction({
          plantId: id,
          taskType: "rotate",
          action: "done",
          revision: schedule.revision,
          scheduleId: schedule.id,
        }),
      );
      const done = await unwrap(completeTask(task.id));
      const activity = async () =>
        (await getCareActivity(first, Date.now() + 1000)).filter((e) => e.plant.id === id);
      expect(await activity()).toHaveLength(2);
      expect(await activity()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: result.logId, taskType: "rotate", reversible: true, oneOff: false }),
          expect.objectContaining({
            id: task.id,
            oneOff: true,
            label: task.title,
            at: done.completedAt,
            reversible: true,
          }),
        ]),
      );
      expect((await getCareActivity(first - 1000, first - 1)).filter((e) => e.plant.id === id)).toEqual([]);
      owner = b;
      expect(await activity()).toEqual([]);
      const other = await unwrap(findGardenPlants());
      expect(other.some((p) => p.id === id)).toBe(false);
      owner = a;
      await db.update(schedules).set({ intervalDays: 10 }).where(eq(schedules.id, schedule.id));
      expect((await activity()).find((e) => e.id === result.logId)?.reversible).toBe(false);
      expect((await undoCare({ plantId: id, logId: result.logId })).ok).toBe(false);
      await unwrap(undoTask(task.id, done.completedAt));
      expect(await activity()).toHaveLength(1);
      await unwrap(archivePlant(id));
      expect(await activity()).toEqual([]);
      expect((await unwrap(findGardenPlants())).some((p) => p.id === id)).toBe(false);
    } finally {
      owner = a;
      await db.delete(plants).where(eq(plants.id, id));
    }
  });
  it("keeps labels without weather but rejects partial coordinate changes", async () => {
    const read = async () => (await db.select().from(settings).where(eq(settings.userId, a)))[0];
    await unwrap(updateSettings({ homeCity: "Weather", homeLat: 1, homeLon: 2 }));
    const before = await read();
    for (const patch of [
      { homeCity: "Missing pair" },
      { homeLat: 2, homeLon: 3 },
      { homeCity: "Mixed", homeLat: null, homeLon: 3 },
      { homeCity: null, homeLat: 1, homeLon: 2 },
    ]) {
      expect((await updateSettings(patch)).ok).toBe(false);
      expect(await read()).toEqual(before);
    }
    await unwrap(updateSettings({ homeCity: "My balcony", homeLat: null, homeLon: null }));
    expect(await read()).toMatchObject({ homeCity: "My balcony", homeLat: null, homeLon: null });
    await unwrap(updateSettings({ homeCity: null, homeLat: null, homeLon: null }));
  });
  it("honors AI off and reuses stored intervals for specimens, cuttings, promotions and other owners", async () => {
    await db.update(settings).set({ aiEnabled: false }).where(eq(settings.userId, a));
    await createPlant({ nickname: "Manual", canonicalName: b });
    await db.insert(species).values({ canonicalName: a, waterFreqDays: 7, repotFreqDays: 10 });
    const make = () => unwrap(createPlant({ nickname: "Olive", canonicalName: a }));
    const first = await make(),
      second = await make();
    const cutting = await unwrap(propagateFrom(first));
    await addToWishlist(a);
    expect(generateCareProfile).not.toHaveBeenCalled();
    const id = (await listWishlist())[0].id;
    const promoted = await unwrap(promoteToGarden(id));
    for (const pid of [first, second, cutting, promoted]) {
      const rows = await getPlantSchedules(pid);
      expect(rows.map((r) => [r.userId, r.intervalDays])).toEqual([
        [a, 7],
        [a, 90],
      ]);
      expect(rows[1].nextDueAt).toBe(addDays(rows[0].nextDueAt, 83).getTime());
    }
    owner = b;
    try {
      expect(await getPlantSchedules(first)).toEqual([]);
      expect((await getPlantSchedules(await make())).map((s) => s.userId)).toEqual([b, b]);
    } finally {
      owner = a;
    }
  });

  it("saves an explicit first watering once, honors opt-out and refuses invalid reminders atomically", async () => {
    const draft = { requestId: crypto.randomUUID(), nickname: "Juniper" };
    const watering = { day: "2032-02-29", intervalDays: 11 };
    const noPlant = () => db.select().from(plants).where(eq(plants.requestId, draft.requestId));
    for (const invalid of [
      { ...watering, day: "2031-02-29" },
      { ...watering, intervalDays: 1.5 },
      { ...watering, intervalDays: 366 },
    ]) {
      expect((await createPlant({ ...draft, watering: invalid })).ok).toBe(false);
      expect(await noPlant()).toHaveLength(0);
    }
    const keys: string[] = [];
    const canonicalName = crypto.randomUUID();
    await db.insert(species).values({ canonicalName, waterFreqDays: 5, repotFreqDays: 365 });
    try {
      const id = await unwrap(createPlant({ ...draft, watering }));
      keys.push(id);
      expect(await unwrap(createPlant({ ...draft, watering }))).toBe(id);
      for (const changed of [
        { watering: { ...watering, intervalDays: 8 } },
        { watering: null },
        { canonicalName },
        { acquisitionSource: "gifted" as const },
        { emoji: "🌵" },
      ]) {
        expect(await createPlant({ ...draft, watering, ...changed })).toMatchObject({ ok: false });
      }
      expect(await noPlant()).toHaveLength(1);
      expect(await getPlantSchedules(id)).toMatchObject([
        { userId: a, intervalDays: 11, taskType: "water", nextDueAt: new Date(2032, 1, 29, 12).getTime() },
      ]);
      const named = { nickname: "New specimen", canonicalName };
      const withProfile = await unwrap(createPlant({ ...named, watering }));
      const optedOut = await unwrap(createPlant({ ...named, watering: null }));
      keys.push(withProfile, optedOut);
      expect((await getPlantSchedules(withProfile)).filter((s) => s.taskType === "water")).toMatchObject([
        { intervalDays: 11 },
      ]);
      expect((await getPlantSchedules(optedOut)).map((s) => s.taskType)).toEqual(["repot"]);
    } finally {
      if (keys.length) await db.delete(plants).where(inArray(plants.id, keys));
      await db.delete(species).where(eq(species.canonicalName, canonicalName));
    }
  });
  it("rejects cross-owner references and extra write fields before side effects", async () => {
    const [room] = await db.insert(rooms).values({ name: "Private", userId: b }).returning();
    const before = await db.select().from(plants).where(eq(plants.userId, a));
    expect(await createPlant({ nickname: "Wrong room", roomId: room.id })).toMatchObject({ ok: false });
    expect(await createPlant({ nickname: "   " })).toMatchObject({ ok: false });
    expect(await updatePlant(before[0].id, { roomId: room.id })).toMatchObject({ ok: false });
    expect(await updatePlant(before[0].id, { userId: b } as never)).toMatchObject({ ok: false });
    expect(await updateSettings({ userId: b } as never)).toMatchObject({ ok: false });
    expect(await db.select().from(plants).where(eq(plants.userId, a))).toEqual(before);
    expect((await getOrCreateUserSettings(a)).aiEnabled).toBe(false);
  });
  it("serializes duplicate wishlist additions and claims a promotion once", async () => {
    const adds = await Promise.all([addToWishlist(a), addToWishlist(a.toUpperCase())]);
    expect(adds.filter((r) => r.ok)).toHaveLength(1);
    const [wish] = await listWishlist();
    const promoted = await Promise.all([promoteToGarden(wish.id), promoteToGarden(wish.id)]);
    expect(promoted.filter((r) => r.ok)).toHaveLength(1);
    expect(await listWishlist()).toEqual([]);
  });

  it("cannot consume a different wish with a reused creation identity", async () => {
    const names = ["Garden fern " + crypto.randomUUID(), "Moss " + crypto.randomUUID()];
    const requestId = crypto.randomUUID();
    const details = { nickname: "Patio plant", requestId };
    try {
      for (const name of names) await unwrap(addToWishlist(name));
      const wishes = (await listWishlist()).filter((w) => names.includes(w.canonicalName));
      expect(wishes).toHaveLength(2);
      const results = await Promise.all(wishes.map((w) => promoteToGarden(w.id, details)));
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      const remaining = (await listWishlist()).filter((w) => names.includes(w.canonicalName));
      expect(remaining).toHaveLength(1);
      expect((await promoteToGarden(remaining[0].id, details)).ok).toBe(false);
      expect(await listWishlist()).toContainEqual(remaining[0]);
      expect(await db.select().from(plants).where(eq(plants.requestId, requestId))).toHaveLength(1);
    } finally {
      for (const w of await listWishlist())
        if (names.includes(w.canonicalName)) await removeFromWishlist(w.id);
      await db.delete(plants).where(eq(plants.requestId, requestId));
      await db.delete(species).where(inArray(species.canonicalName, names));
    }
  });

  it("keeps a wish until its reviewed details save, then recovers the same promotion after a lost reply", async () => {
    const name = "Window fern " + crypto.randomUUID();
    await unwrap(addToWishlist(name));
    const wish = (await listWishlist()).find((w) => w.canonicalName === name)!;
    const details = {
      nickname: "New fern",
      requestId: crypto.randomUUID(),
      watering: { day: "2032-02-29", intervalDays: 8 },
    };
    const read = () => db.select().from(plants).where(eq(plants.requestId, details.requestId));
    try {
      expect((await promoteToGarden(wish.id, { ...details, roomId: crypto.randomUUID() })).ok).toBe(false);
      expect(await read()).toHaveLength(0);
      expect(await listWishlist()).toContainEqual(wish);
      const promoted = await unwrap(promoteToGarden(wish.id, details));
      expect(await unwrap(promoteToGarden(wish.id, details))).toBe(promoted);
      expect(await promoteToGarden(wish.id, { ...details, watering: null })).toMatchObject({ ok: false });
      expect(await read()).toHaveLength(1);
      expect((await read())[0].nickname).toBe(details.nickname);
      expect(await getPlantSchedules(promoted)).toMatchObject([{ intervalDays: 8 }]);
      expect(await listWishlist()).not.toContainEqual(wish);
      owner = b;
      expect((await promoteToGarden(wish.id, details)).ok).toBe(false);
    } finally {
      owner = a;
      await db.delete(plants).where(eq(plants.requestId, details.requestId));
      await db.delete(species).where(eq(species.canonicalName, name));
    }
  });

  async function fixture() {
    const plantId = await unwrap(createPlant({ nickname: "Olive" }));
    const [s] = await db
      .insert(schedules)
      .values({ plantId, userId: a, taskType: "rotate", intervalDays: 7, nextDueAt: 1234 })
      .returning();
    const read = async () => (await getPlantSchedules(plantId))[0];
    const act = (revision: string, action: "snooze" | "done") =>
      logCareAction({ plantId, taskType: "rotate", scheduleId: s.id, revision, action, snoozeDays: 1 });
    return { plantId, s, read, act };
  }

  it("deletes old snooze history without changing later completion, restores exact nullable snapshot once", async () => {
    const { plantId, s, read, act } = await fixture();
    const snooze = await act(s.revision, "snooze");
    if (!snooze.ok) throw Error(snooze.error);
    const prior = await read();
    const done = await act(prior.revision, "done");
    if (!done.ok) throw Error(done.error);
    const after = await read();
    expect(after.lastCompletedAt).toBeTruthy();
    const old = { plantId, logId: snooze.data.logId };
    expect((await undoCare(old)).ok).toBe(false);
    expect((await deleteCareLogEntry(old)).ok).toBe(true);
    expect(await read()).toEqual(after);
    const undo = () => undoCare({ plantId, logId: done.data.logId });
    expect((await undo()).ok).toBe(true);
    expect(await read()).toMatchObject({ nextDueAt: prior.nextDueAt, lastCompletedAt: null });
    expect((await undo()).ok).toBe(false);
  });

  it("rejects double submits, late Undo, recreated schedules and legacy entries", async () => {
    const { plantId, s, read, act } = await fixture();
    const results = await Promise.all([act(s.revision, "done"), act(s.revision, "done")]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const logs = await db.select().from(careLog).where(eq(careLog.plantId, plantId));
    expect(logs).toHaveLength(1);
    const stale = () => undoCare({ plantId, logId: logs[0].id });
    await db.update(schedules).set({ intervalDays: 12 }).where(eq(schedules.id, s.id));
    expect((await stale()).ok).toBe(false);
    await db.delete(schedules).where(eq(schedules.id, s.id));
    await db.insert(schedules).values({ ...s, id: crypto.randomUUID(), nextDueAt: 999 });
    expect((await stale()).ok).toBe(false);
    const [legacy] = await db
      .insert(careLog)
      .values({ userId: a, plantId, taskType: "rotate", action: "done", occurredAt: 1 })
      .returning();
    expect((await undoCare({ plantId, logId: legacy.id })).ok).toBe(false);
    expect((await read()).nextDueAt).toBe(999);
  });

  it("recovers the same receipt and Undo after a lost response, only until another write", async () => {
    const { plantId, s, read } = await fixture();
    const input = {
      plantId,
      taskType: s.taskType,
      action: "done" as const,
      revision: s.revision,
      scheduleId: s.id,
      requestId: crypto.randomUUID(),
    };
    const [first, retry] = await Promise.all([logCareAction(input), logCareAction(input)]);
    if (!first.ok) throw Error(first.error);
    expect(retry).toEqual(first);
    const after = await read();
    expect(await logCareAction(input)).toEqual(first);
    expect((await logCareAction({ ...input, action: "skip" })).ok).toBe(false);
    expect((await logCareAction({ ...input, requestId: crypto.randomUUID() })).ok).toBe(false);
    expect(await read()).toEqual(after);
    expect(await db.select().from(careLog).where(eq(careLog.plantId, plantId))).toHaveLength(1);
    expect((await undoCare({ plantId, logId: first.data.logId })).ok).toBe(true);
    expect((await logCareAction(input)).ok).toBe(false);
    expect(await read()).toMatchObject({ nextDueAt: s.nextDueAt, lastCompletedAt: null });
  });

  it("rejects malformed care before touching the schedule", async () => {
    const { plantId, s, read } = await fixture();
    const input = {
      plantId,
      taskType: s.taskType,
      action: "done" as const,
      revision: s.revision,
      scheduleId: s.id,
    };
    for (const invalid of [
      { ...input, requestId: "bad" },
      { ...input, reason: 5 },
      { ...input, action: "snooze", snoozeDays: 2 },
      null,
    ]) {
      expect((await logCareAction(invalid as typeof input)).ok).toBe(false);
      expect(await read()).toEqual(s);
    }
    expect(await db.select().from(careLog).where(eq(careLog.plantId, plantId))).toHaveLength(0);
  });

  it("keeps an early completion from moving a future task forward", async () => {
    const { s, act, read } = await fixture();
    const due = addDays(Date.now(), 30).getTime();
    await db.update(schedules).set({ nextDueAt: due }).where(eq(schedules.id, s.id));
    await unwrap(act((await read()).revision, "done"));
    expect((await read()).nextDueAt).toBeGreaterThanOrEqual(due);
  });
  it("rechecks identity after weather work without holding a lock or writing a stale log", async () => {
    const { s, read, plantId } = await fixture();
    await db.update(schedules).set({ taskType: "water" }).where(eq(schedules.id, s.id));
    await db.update(settings).set({ homeLat: 2, homeLon: 3 }).where(eq(settings.userId, a));
    const release = Promise.withResolvers<null>();
    const started = Promise.withResolvers<void>();
    vi.mocked(getWeatherSummary).mockImplementationOnce(() => {
      started.resolve();
      return release.promise;
    });
    try {
      const row = await read();
      const request = logCareAction({
        plantId,
        taskType: "water",
        action: "done",
        scheduleId: row.id,
        revision: row.revision,
      });
      await started.promise;
      await db.update(schedules).set({ intervalDays: 12 }).where(eq(schedules.id, s.id));
      release.resolve(null);
      expect(await request).toMatchObject({ ok: false });
      expect(await read()).toMatchObject({ nextDueAt: 1234, intervalDays: 12, lastCompletedAt: null });
      expect(await db.select().from(careLog).where(eq(careLog.plantId, plantId))).toHaveLength(0);
      await db.update(plants).set({ archivedAt: 1 }).where(eq(plants.id, plantId));
      const calls = vi.mocked(getWeatherSummary).mock.calls.length;
      expect(
        await logCareAction({
          plantId,
          taskType: "water",
          action: "done",
          scheduleId: row.id,
          revision: (await read()).revision,
        }),
      ).toMatchObject({ ok: false });
      expect(vi.mocked(getWeatherSummary).mock.calls).toHaveLength(calls);
    } finally {
      release.resolve(null);
      await db.update(settings).set({ homeLat: null, homeLon: null }).where(eq(settings.userId, a));
    }
  });
  it("binds a signed snooze to its owner and schedule revision and rejects a replay", async () => {
    vi.stubEnv("PLANTS_SHARED_SECRET", crypto.randomUUID());
    try {
      const { plantId, s, read } = await fixture();
      const token = (userId: string) =>
        signActionToken({
          plantId,
          userId,
          scheduleId: s.id,
          revision: s.revision,
          taskType: "rotate",
          days: 3,
        });
      const post = (value: string | null) =>
        snoozeReminder(
          new Request("http://127.0.0.1/api/cron/snooze", {
            method: "POST",
            body: JSON.stringify({ token: value }),
          }),
        );
      expect((await post(token(b))).status).toBe(404);
      expect((await post("invalid")).status).toBe(403);
      expect(await read()).toEqual(s);
      const signed = token(a);
      expect((await post(signed)).status).toBe(200);
      const current = await read();
      expect(current.nextDueAt).toBeGreaterThan(Date.now() + 2 * 86400000);
      expect((await post(signed)).status).toBe(409);
      expect(await read()).toEqual(current);
      const logs = await db.select().from(careLog).where(eq(careLog.plantId, plantId));
      expect(logs).toHaveLength(1);
      await unwrap(undoCare({ plantId, logId: logs[0].id }));
      expect(await read()).toMatchObject({ nextDueAt: 1234, lastCompletedAt: null });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("loads compact owner-scoped cards and calendar choices, including exact date bounds", async () => {
    const initial = await countPlants();
    const { plantId, s } = await fixture();
    const roomId = crypto.randomUUID();
    try {
      await db.insert(rooms).values({ id: roomId, name: "Other room", userId: b });
      await db.update(plants).set({ roomId, notes: "Check shelf" }).where(eq(plants.id, plantId));
      await db.insert(tasks).values({ plantId, userId: a, title: "Inspect", dueAt: 1235 });
      const card = (await listPlants({ search: "shelf" })).find((row) => row.plant.id === plantId);
      expect(card?.room).toBeNull();
      expect(card?.plant).not.toHaveProperty("notes");
      expect(card?.plant).not.toHaveProperty("userId");
      const choices = () => listCalendarPlants().then((rows) => rows.find((row) => row.id === plantId));
      expect(await choices()).toEqual({ id: plantId, nickname: "Olive", room: null });
      expect(await countPlants()).toEqual({ ...initial, active: initial.active + 1 });
      const window = await agenda(a, 1234, 1234, 1235);
      const due = window.due.find((row) => row.schedule.id === s.id);
      expect(due?.plant).toEqual({ id: plantId, nickname: "Olive", heroPhotoId: null, emoji: null });
      expect(due?.schedule).toMatchObject({ revision: s.revision, taskType: "rotate", intervalDays: 7 });
      expect(window.upcoming.find((row) => row.plant.id === plantId)?.schedule.customLabel).toBe("Inspect");
      const later = await agenda(a, 1234, 1234, 1235, 1235);
      expect(later.due.some((row) => row.plant.id === plantId)).toBe(false);
      expect(later.upcoming.some((row) => row.plant.id === plantId)).toBe(true);
      expect((await agenda(a, 1234, 1234, 1234)).upcoming).toEqual([]);
      owner = b;
      expect(await choices()).toBeUndefined();
      owner = a;
      await db.update(plants).set({ archivedAt: 1234 }).where(eq(plants.id, plantId));
      expect(await choices()).toBeUndefined();
      expect(await countPlants()).toEqual({ ...initial, archived: initial.archived + 1 });
    } finally {
      owner = a;
      await db.delete(plants).where(eq(plants.id, plantId));
      await db.delete(rooms).where(eq(rooms.id, roomId));
    }
  });

  it("shows open one-offs due later today and tomorrow without recurring logs", async () => {
    const plantId = await unwrap(createPlant({ nickname: "Elm" }));
    const now = new Date(2026, 2, 10, 10).getTime();
    const [task] = await db
      .insert(tasks)
      .values(
        [0, 1].map((d) => ({ plantId, userId: a, title: "Check", dueAt: now + 3600000 + 86400000 * d })),
      )
      .returning();
    const data = () => getTodayData(now);
    expect((await data()).due.some((r) => r.taskId === task.id)).toBe(true);
    expect((await data()).upcoming.some((r) => r.plant.id === plantId)).toBe(true);
    const result = await completeTask(task.id);
    if (!result.ok) throw Error(result.error);
    expect((await completeTask(task.id)).ok).toBe(false);
    expect((await data()).due.some((r) => r.taskId === task.id)).toBe(false);
    expect((await undoTask(task.id, result.data.completedAt)).ok).toBe(true);
    expect((await data()).due.some((r) => r.taskId === task.id)).toBe(true);
    expect(await db.select().from(careLog).where(eq(careLog.plantId, plantId))).toHaveLength(0);
  });

  it("rejects invalid civil dates, empty titles and foreign or archived task writes", async () => {
    const plantId = await unwrap(createPlant({ nickname: "Fig" }));
    const input = { plantId, title: "Inspect tray", day: "2028-02-29" };
    for (const day of ["", "2027-02-29", "2028-2-29", "2028-03-00"]) {
      expect(await createTask({ ...input, day })).toMatchObject({ ok: false });
    }
    expect(await createTask({ ...input, title: "  " })).toMatchObject({ ok: false });
    expect(await createTask({ ...input, title: "a".repeat(201) })).toMatchObject({ ok: false });
    const requestId = crypto.randomUUID();
    const [first, retried] = await Promise.all([
      unwrap(createTask({ ...input, requestId })),
      unwrap(createTask({ ...input, requestId })),
    ]);
    expect(first).toEqual(retried);
    expect(await createTask({ ...input, title: "Something else", requestId })).toMatchObject({ ok: false });
    expect(first.dueAt).toBe(new Date(2028, 1, 29, 12).getTime());
    const second = await unwrap(createTask({ ...input, title: "Repot" }));
    const completed = await unwrap(completeTask(second.id));
    const check = async () => {
      expect(await createTask(input)).toMatchObject({ ok: false });
      expect(await completeTask(first.id)).toMatchObject({ ok: false });
      expect(await deleteTask(first.id)).toMatchObject({ ok: false });
      expect(await undoTask(second.id, completed.completedAt)).toMatchObject({ ok: false });
    };
    owner = b;
    try {
      await check();
    } finally {
      owner = a;
    }
    await db.update(plants).set({ archivedAt: Date.now() }).where(eq(plants.id, plantId));
    await check();
    expect(await db.select().from(tasks).where(eq(tasks.plantId, plantId))).toEqual(
      expect.arrayContaining([first, { ...second, completedAt: completed.completedAt }]),
    );
    await db.update(plants).set({ archivedAt: null, userId: b }).where(eq(plants.id, plantId));
    await check();
  });

  it("uses the same civil overdue boundary in Garden and Today, even after the due time", async () => {
    const { plantId, s } = await fixture();
    const start = new Date().setHours(0, 0, 0, 0);
    const check = async (due: number, overdue: boolean) => {
      await db.update(schedules).set({ nextDueAt: due }).where(eq(schedules.id, s.id));
      const card = (await listPlants()).find((row) => row.plant.id === plantId)?.care;
      const row = (await getTodayData()).due.find((row) => row.schedule.id === s.id);
      expect(card?.overdue).toBe(overdue);
      expect(row?.daysOverdue).toBe(overdue ? 1 : 0);
    };
    await check(start, false);
    await check(start - 1, true);
  });

  it("shows the most urgent open task on a Garden card and excludes archived schedules", async () => {
    const { plantId, s } = await fixture();
    const open = await unwrap(createTask({ plantId, title: "Check support", day: "2024-02-29" }));
    await db
      .update(schedules)
      .set({ nextDueAt: open.dueAt + 86400000 })
      .where(eq(schedules.id, s.id));
    const card = async (archived = false) =>
      (await listPlants({ archived })).find((row) => row.plant.id === plantId)?.care;
    expect(await card()).toMatchObject({ nextDueAt: open.dueAt, nextTaskType: "custom", overdue: true });
    const results = await Promise.all([completeTask(open.id), completeTask(open.id)]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(await card()).toMatchObject({ nextDueAt: open.dueAt + 86400000, nextTaskType: "rotate" });
    await db.update(plants).set({ archivedAt: 1 }).where(eq(plants.id, plantId));
    expect(await card(true)).toMatchObject({ nextDueAt: null, nextTaskType: null, overdue: false });
  });

  it("retries a plant or cutting once per owner, including simultaneous requests and a stale advance", async () => {
    const requestId = crypto.randomUUID();
    const add = () => unwrap(createPlant({ nickname: "Aloe", requestId }));
    const [first, replayed] = await Promise.all([add(), add()]);
    expect(replayed).toBe(first);
    expect(await add()).toBe(first);
    owner = b;
    try {
      expect(await add()).not.toBe(first);
    } finally {
      owner = a;
    }
    const cutId = crypto.randomUUID();
    const [cut, secondCut] = await Promise.all([
      unwrap(propagateFrom(first, cutId)),
      unwrap(propagateFrom(first, cutId)),
    ]);
    expect(secondCut).toBe(cut);
    expect(await db.select().from(plants).where(eq(plants.parentPlantId, first))).toHaveLength(1);
    const advance = () => advancePropagation(cut, "rooting");
    const attempts = await Promise.all([advance(), advance()]);
    expect(attempts.filter((result) => result.ok)).toHaveLength(1);
    expect(await unwrap(advancePropagation(cut, "potted"))).toBe("established");
    expect(await unwrap(advancePropagation(cut, "established"))).toBe(null);
    expect(await advance()).toMatchObject({ ok: false });
    await db.update(plants).set({ archivedAt: 1 }).where(eq(plants.id, first));
    expect(await propagateFrom(first, crypto.randomUUID())).toMatchObject({ ok: false });
  });

  it("expires Undo across archive and restore and keeps archived schedules read-only", async () => {
    const { plantId, s, act, read } = await fixture();
    const { logId } = await unwrap(act(s.revision, "done"));
    const after = await read();
    await unwrap(archivePlant(plantId));
    expect((await undoCare({ plantId, logId })).ok).toBe(false);
    const [archived] = await db.select().from(schedules).where(eq(schedules.id, s.id));
    expect((await toggleSchedule(s.id, false, archived.revision)).ok).toBe(false);
    expect((await deleteSchedule(s.id, archived.revision)).ok).toBe(false);
    await unwrap(restorePlant(plantId));
    expect((await undoCare({ plantId, logId })).ok).toBe(false);
    expect(await read()).toMatchObject({
      enabled: true,
      nextDueAt: after.nextDueAt,
      lastCompletedAt: after.lastCompletedAt,
    });
  });

  it("blocks cross-owner cascades locally and editing a schedule on somebody else's plant", async () => {
    const [room] = await db.insert(rooms).values({ name: "Mixed room", userId: a }).returning();
    const [foreign] = await db
      .insert(plants)
      .values({ nickname: "Legacy", roomId: room.id, userId: b })
      .returning();
    const [mixed] = await db
      .insert(schedules)
      .values({ userId: a, plantId: foreign.id, taskType: "mist", intervalDays: 3, nextDueAt: 42 })
      .returning();
    const plantId = await unwrap(createPlant({ nickname: "Owned" }));
    const [photo] = await db
      .insert(photos)
      .values({ userId: a, plantId, width: 2, height: 2, filename: "fixture.webp", takenAt: 1 })
      .returning();
    const [linked] = await db
      .insert(notes)
      .values({ userId: b, plantId: foreign.id, photoId: photo.id, body: "Mixed", occurredAt: 1 })
      .returning();
    const other = await unwrap(createPlant({ nickname: "Separate" }));
    expect((await deletePlant(other)).ok).toBe(true);
    expect(await getPlantSchedules(foreign.id)).toEqual([]);
    expect((await toggleSchedule(mixed.id, false, mixed.revision)).ok).toBe(false);
    expect((await deleteSchedule(mixed.id, mixed.revision)).ok).toBe(false);
    expect((await deleteRoom(room.id)).ok).toBe(false);
    expect((await deletePhoto(plantId, photo.id)).ok).toBe(false);
    expect((await deletePlant(plantId)).ok).toBe(false);
    const [note] = await db.select().from(notes).where(eq(notes.id, linked.id));
    expect(note).toEqual(linked);
    const [same] = await db.select().from(plants).where(eq(plants.id, foreign.id));
    expect(same).toEqual(foreign);
    // Only after verifying the rejected actions did not change any fields,
    // allow the actual owner to refresh the cached score.
    owner = b;
    try {
      expect(await refreshHealthScore(foreign.id)).toBe(100);
    } finally {
      owner = a;
    }
  });

  it("retains cuttings without dangling parent references after permanent deletion", async () => {
    const parent = await unwrap(createPlant({ nickname: "Parent" }));
    const id = await unwrap(propagateFrom(parent));
    await unwrap(deletePlant(parent));
    const [cutting] = await db.select().from(plants).where(eq(plants.id, id));
    expect(cutting).toMatchObject({ parentPlantId: null, propagationStage: "rooting" });
    await unwrap(advancePropagation(id, "rooting"));
  });

  it("saves a retried journal draft exactly once and rejects conflicting retries", async () => {
    const { plantId } = await fixture();
    const request = { plantId, requestId: crypto.randomUUID(), body: "Sprouted" };
    expect((await Promise.all([addNote(request), addNote(request)])).every((r) => r.ok)).toBe(true);
    expect(await db.select().from(notes).where(eq(notes.plantId, plantId))).toHaveLength(1);
    expect((await addNote({ ...request, body: "different" })).ok).toBe(false);
    expect((await addNote({ ...request, occurredAt: NaN })).ok).toBe(false);
    expect((await addNote({ plantId, body: " " })).ok).toBe(false);
  });
});
