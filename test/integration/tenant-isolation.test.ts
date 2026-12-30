/**
 * Cross-tenant isolation verifies that multi-user mode
 * actually scopes data per user.
 *
 * This is an INTEGRATION test: it runs the real action / query functions from
 * lib/actions/* and lib/queries.ts against a real Postgres database. Those
 * functions resolve the caller via requireUserId() (mocked here so we can "act
 * as" user A or user B) and read/write through the real `unscopedDb`. So this
 * exercises the true scoping path: the only thing keeping B out of A's rows is
 * the `eq(table.userId, ...)` predicates the actions add — nothing else.
 *
 * Global setup validates TEST_DATABASE_URL before this suite runs. Local
 * runs without a database report skips. CI requires all integration tests.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* ---------------------------------------------------------------------------
 * 1. Point the app's DB module at the test database BEFORE anything imports it.
 *
 * lib/db.ts reads DATABASE_URL at module-eval time and builds its own pool;
 * the real `unscopedDb` the actions use comes from there. vi.hoisted() runs
 * before the static imports below, so setting the env here guarantees the
 * action modules connect to the test DB and not a dev/prod database.
 * -------------------------------------------------------------------------*/
const { DB_URL } = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL ?? "";
  if (url) process.env.DATABASE_URL = url;
  return { DB_URL: url };
});

const HAS_DB = DB_URL.length > 0;
// Gate the whole suite on a real DB. describe.skip still prints the suite name
// (so the skip is visible), and we also log a clear, actionable reason once.
const suite = HAS_DB ? describe : describe.skip;
if (!HAS_DB) {
  console.log(
    "[tenant-isolation] SKIPPED — set TEST_DATABASE_URL to a " +
      "Postgres test database to run the cross-tenant isolation suite.",
  );
}

/* ---------------------------------------------------------------------------
 * 2. Mock @/lib/tenant so requireUserId() returns a value we control per-call.
 *
 * `currentUserId` is flipped by actAs() between the two seeded users. Every
 * action/query under test calls this mock, so flipping it is exactly "log in
 * as the other user".
 * -------------------------------------------------------------------------*/
let currentUserId = "";
vi.mock("@/lib/tenant", () => ({
  requireUserId: vi.fn(async () => {
    if (!currentUserId) throw new Error("UNAUTHENTICATED");
    return currentUserId;
  }),
  getOptionalUserId: vi.fn(async () => currentUserId || null),
  getCurrentUser: vi.fn(async () => (currentUserId ? { id: currentUserId } : null)),
}));

/* ---------------------------------------------------------------------------
 * 3. Neutralize side effects that have nothing to do with tenancy.
 *   - next/cache: revalidatePath() throws outside a Next request context.
 *   - @/lib/images: processAndStore/deletePlantImages touch disk + sharp.
 * -------------------------------------------------------------------------*/
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));

vi.mock("@/lib/images", () => ({
  processAndStore: vi.fn(),
  deletePlantImages: vi.fn(async () => {}),
}));

/* ---------------------------------------------------------------------------
 * 4. Real imports — these resolve the mocks above and the real `unscopedDb`.
 * -------------------------------------------------------------------------*/
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { eq, inArray } from "drizzle-orm";
import * as schema from "@/db/schema";
import { user } from "@/db/auth-schema";

import { createPlant, updatePlant, deletePlant, logCareAction } from "@/lib/actions/plants";
import { addNote } from "@/lib/actions/notes";
import { createRoom, listRooms, deleteRoom, setRoomLight } from "@/lib/actions/rooms";
import { createTag, listTags, attachTag, detachTag, deleteTag } from "@/lib/actions/tags";
import {
  createCollection,
  listCollections,
  addPlantToCollection,
  removePlantFromCollection,
  deleteCollection,
} from "@/lib/actions/collections";
import { saveDisplayName } from "@/lib/actions/settings";
import { upsertSchedule } from "@/lib/actions/schedules";
import { listPlants, getPlant, getPlantTimeline, getPlantSchedules } from "@/lib/queries";

// A dedicated pg connection for setup/teardown + raw assertions. Separate from
// the app's pool so we can verify the DB's ground truth directly.
const pool = new Pool({ connectionString: DB_URL });
const db = drizzle(pool, { schema });

async function success<T>(request: Promise<import("@/lib/result").Result<T>>) {
  const result = await request;
  if (!result.ok) throw Error(result.error);
  return result.data;
}

function actAs(userId: string) {
  currentUserId = userId;
}

// Unique, namespaced ids so a crash mid-run never collides with a rerun and
// our teardown can target exactly our rows.
const RUN = `tenant-iso-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const USER_A = `${RUN}-A`;
const USER_B = `${RUN}-B`;

async function seedUser(id: string) {
  await db
    .insert(user)
    .values({
      id,
      name: id,
      email: `${id}@example.test`,
      emailVerified: true,
    })
    .onConflictDoNothing();
}

suite("cross-tenant isolation", () => {
  beforeAll(async () => {
    // Ensure the schema exists. The migrator is idempotent (it tracks applied
    // migrations in drizzle's journal table), so this is safe to run against an
    // already-migrated test DB and self-provisions a fresh one.
    await migrate(db, { migrationsFolder: "./db/migrations" });
    await seedUser(USER_A);
    await seedUser(USER_B);
  });

  afterAll(async () => {
    // Deleting the users cascades to every per-user row (FK onDelete: cascade),
    // leaving the test DB exactly as we found it.
    await db.delete(user).where(inArray(user.id, [USER_A, USER_B]));
    await pool.end();
  });

  beforeEach(() => {
    currentUserId = "";
  });

  it("rejects blank names and edits only the signed-in gardener's display name", async () => {
    const names = async () =>
      Object.fromEntries(
        (
          await db
            .select({ id: user.id, name: user.name })
            .from(user)
            .where(inArray(user.id, [USER_A, USER_B]))
        ).map((row) => [row.id, row.name]),
      );
    actAs(USER_A);
    expect((await saveDisplayName("   ")).ok).toBe(false);
    expect((await saveDisplayName("a".repeat(101))).ok).toBe(false);
    expect(await names()).toEqual({ [USER_A]: USER_A, [USER_B]: USER_B });
    await success(saveDisplayName("  Pat Green  "));
    expect(await names()).toEqual({ [USER_A]: "Pat Green", [USER_B]: USER_B });
    await success(saveDisplayName(USER_A));
  });

  it("list/get: B cannot read A's plant; A still can", async () => {
    actAs(USER_A);
    const result = await createPlant({ nickname: "A-Monstera" });
    if (!result.ok) throw Error(result.error);
    const plantId = result.data;

    // A sees it.
    actAs(USER_A);
    const aList = await listPlants();
    expect(aList.some((r) => r.plant.id === plantId)).toBe(true);
    const aGet = await getPlant(plantId);
    expect(aGet?.plant.id).toBe(plantId);

    // B does not — neither in the list nor by direct id lookup.
    actAs(USER_B);
    const bList = await listPlants();
    expect(bList.some((r) => r.plant.id === plantId)).toBe(false); // assertion
    const bGet = await getPlant(plantId);
    expect(bGet).toBeNull(); // assertion
  });

  it("update: B cannot mutate A's plant; A's data is untouched", async () => {
    actAs(USER_A);
    const result = await createPlant({ nickname: "A-Original" });
    if (!result.ok) throw Error(result.error);
    const plantId = result.data;

    // B attempts to rename A's plant — the WHERE userId guard matches no rows.
    actAs(USER_B);
    await updatePlant(plantId, { nickname: "HACKED-by-B" });

    // Ground truth: the row is unchanged and still owned by A.
    const [row] = await db.select().from(schema.plants).where(eq(schema.plants.id, plantId));
    expect(row?.nickname).toBe("A-Original"); // assertion
    expect(row?.userId).toBe(USER_A); // assertion

    // And A can still update their own plant.
    actAs(USER_A);
    await updatePlant(plantId, { nickname: "A-Renamed" });
    const aGet = await getPlant(plantId);
    expect(aGet?.plant.nickname).toBe("A-Renamed"); // assertion
  });

  it("delete: B cannot delete A's plant; A can delete their own", async () => {
    actAs(USER_A);
    const result = await createPlant({ nickname: "A-ToDelete" });
    if (!result.ok) throw Error(result.error);
    const plantId = result.data;

    // B tries to delete A's plant — no-op (ownership check finds nothing).
    actAs(USER_B);
    await deletePlant(plantId);
    const [stillThere] = await db.select().from(schema.plants).where(eq(schema.plants.id, plantId));
    expect(stillThere?.id).toBe(plantId); // assertion — survived B's delete

    // A can delete their own plant.
    actAs(USER_A);
    await deletePlant(plantId);
    const afterA = await db.select().from(schema.plants).where(eq(schema.plants.id, plantId));
    expect(afterA).toHaveLength(0); // assertion
  });

  it("notes: B cannot add a note to, or read notes on, A's plant", async () => {
    actAs(USER_A);
    const result = await createPlant({ nickname: "A-Noted" });
    if (!result.ok) throw Error(result.error);
    const plantId = result.data;
    await addNote({ plantId, body: "A's private observation" });

    // A sees their own note via the timeline query.
    actAs(USER_A);
    const aTimeline = await getPlantTimeline(plantId);
    expect(aTimeline.notes.some((n) => n.body === "A's private observation")).toBe(true);

    // B cannot attach a note to A's plant — addNote rejects (plant not owned).
    actAs(USER_B);
    await expect(addNote({ plantId, body: "B sneaking a note in" })).resolves.toMatchObject({
      ok: false,
      error: "Plant not found.",
    }); // assertion

    // B's timeline view of A's plant is empty (scoped by B's userId).
    actAs(USER_B);
    const bTimeline = await getPlantTimeline(plantId);
    expect(bTimeline.notes).toHaveLength(0); // assertion

    // Ground truth: no note row for A's plant is owned by B, and A's note
    // remained untouched.
    const noteRows = await db.select().from(schema.notes).where(eq(schema.notes.plantId, plantId));
    expect(noteRows.every((n) => n.userId === USER_A)).toBe(true); // assertion
    expect(noteRows.some((n) => n.body === "A's private observation")).toBe(true);
  });

  it("schedules / care log: B cannot read or write A's schedules", async () => {
    actAs(USER_A);
    const created = await createPlant({ nickname: "A-Scheduled" });
    if (!created.ok) throw Error(created.error);
    const plantId = created.data;
    await upsertSchedule({ plantId, taskType: "water", intervalDays: 7 });

    // A sees their schedule.
    actAs(USER_A);
    const aSchedules = await getPlantSchedules(plantId);
    expect(aSchedules.length).toBeGreaterThan(0);
    expect(aSchedules.every((s) => s.userId === USER_A)).toBe(true);

    // B cannot see A's schedules through the scoped query.
    actAs(USER_B);
    const bSchedules = await getPlantSchedules(plantId);
    expect(bSchedules).toHaveLength(0); // assertion

    // B cannot create a schedule on A's plant (parent-ownership check rejects).
    actAs(USER_B);
    expect((await upsertSchedule({ plantId, taskType: "fertilize", intervalDays: 14 })).ok).toBe(false);
    const input = {
      plantId,
      taskType: "water",
      action: "done",
      scheduleId: aSchedules[0].id,
      revision: aSchedules[0].revision,
    } as const;
    expect((await logCareAction(input)).ok).toBe(false);
    expect(await db.select().from(schema.careLog).where(eq(schema.careLog.plantId, plantId))).toHaveLength(0);
    actAs(USER_A);
    expect(await getPlantSchedules(plantId)).toEqual(aSchedules);
    const result = await logCareAction(input);
    if (!result.ok) throw Error(result.error);
    const { logId } = result.data;
    const [logRow] = await db.select().from(schema.careLog).where(eq(schema.careLog.id, logId));
    expect(logRow?.userId).toBe(USER_A); // assertion

    // Ground truth: every schedule row on A's plant belongs to A (B never wrote
    // one despite trying).
    const schedRows = await db.select().from(schema.schedules).where(eq(schema.schedules.plantId, plantId));
    expect(schedRows.every((s) => s.userId === USER_A)).toBe(true); // assertion
  });

  it("normalizes concurrent and duplicate names without overwriting an existing assignment", async () => {
    actAs(USER_A);
    const results = await Promise.all([createTag(" Ferns "), createTag("ferns")]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await createRoom({ name: "   " })).toMatchObject({ ok: false });
    await success(createCollection("Leaves"));
    expect(await createCollection(" leaves ")).toMatchObject({ ok: false });
    expect((await listCollections()).filter((r) => r.name.toLowerCase() === "leaves")).toHaveLength(1);
  });
  it("authorizes both ends of each assignment and rejects stale or foreign changes", async () => {
    actAs(USER_A);
    const room = await success(createRoom({ name: "Kitchen" }));
    const plant = await success(createPlant({ nickname: "Fern", roomId: room.id }));
    const tag = await success(createTag("Nursery"));
    const col = await success(createCollection("Gifts"));
    await success(attachTag(plant, tag.id));
    await success(addPlantToCollection(plant, col.id));
    actAs(USER_B);
    const second = await success(createPlant({ nickname: "Palm" }));
    for (const pid of [plant, second]) {
      expect(await attachTag(pid, tag.id)).toMatchObject({ ok: false });
      expect(await addPlantToCollection(pid, col.id)).toMatchObject({ ok: false });
      expect(await detachTag(pid, tag.id)).toMatchObject({ ok: false });
      expect(await removePlantFromCollection(pid, col.id)).toMatchObject({ ok: false });
    }
    for (const result of [
      await deleteRoom(room.id),
      await deleteTag(tag.id),
      await deleteCollection(col.id),
      await setRoomLight(room.id, "low"),
    ]) {
      expect(result).toMatchObject({ ok: false });
    }
    actAs(USER_A);
    expect((await getPlant(plant))?.room?.id).toBe(room.id);
    await success(detachTag(plant, tag.id));
    await success(removePlantFromCollection(plant, col.id));
    await success(deleteRoom(room.id));
    expect((await getPlant(plant))?.plant.roomId).toBeNull();
    expect(await setRoomLight(room.id, "low")).toMatchObject({ ok: false });
  });

  it("rooms: each user only sees their own rooms", async () => {
    actAs(USER_A);
    const aRoom = await success(createRoom({ name: "A-LivingRoom" }));

    actAs(USER_B);
    const bRoom = await success(createRoom({ name: "B-Bedroom" }));

    // A's room list contains A's room and not B's.
    actAs(USER_A);
    const aRooms = await listRooms();
    expect(aRooms.some((r) => r.id === aRoom!.id)).toBe(true);
    expect(aRooms.some((r) => r.id === bRoom!.id)).toBe(false); // assertion

    // B's room list contains B's room and not A's.
    actAs(USER_B);
    const bRooms = await listRooms();
    expect(bRooms.some((r) => r.id === bRoom!.id)).toBe(true);
    expect(bRooms.some((r) => r.id === aRoom!.id)).toBe(false); // assertion

    // Same room name across tenants must NOT collide (unique index is per-user).
    actAs(USER_B);
    const bRoom2 = await success(createRoom({ name: "A-LivingRoom" }));
    expect(bRoom2!.id).not.toBe(aRoom!.id); // assertion
    expect(bRoom2!.userId).toBe(USER_B);
  });

  it("tags: each user only sees their own tags; same name doesn't collide", async () => {
    actAs(USER_A);
    const aTag = await success(createTag("A-Favorites"));

    actAs(USER_B);
    const bTag = await success(createTag("B-Toxic"));

    // A's tag list contains A's tag and not B's.
    actAs(USER_A);
    const aTags = await listTags();
    expect(aTags.some((t) => t.id === aTag!.id)).toBe(true);
    expect(aTags.some((t) => t.id === bTag!.id)).toBe(false); // assertion

    // B's list is the mirror image.
    actAs(USER_B);
    const bTags = await listTags();
    expect(bTags.some((t) => t.id === bTag!.id)).toBe(true);
    expect(bTags.some((t) => t.id === aTag!.id)).toBe(false); // assertion

    // Same tag name across tenants must NOT collide (unique index is per-user).
    actAs(USER_B);
    const bTag2 = await success(createTag("A-Favorites"));
    expect(bTag2!.id).not.toBe(aTag!.id); // assertion
    expect(bTag2!.userId).toBe(USER_B);
  });

  it("collections: each user only sees their own collections", async () => {
    actAs(USER_A);
    const aCol = await success(createCollection("A-Windowsill"));

    actAs(USER_B);
    const bCol = await success(createCollection("B-Balcony"));

    // A's collection list contains A's collection and not B's.
    actAs(USER_A);
    const aCols = await listCollections();
    expect(aCols.some((c) => c.id === aCol!.id)).toBe(true);
    expect(aCols.some((c) => c.id === bCol!.id)).toBe(false); // assertion

    // B's list is the mirror image.
    actAs(USER_B);
    const bCols = await listCollections();
    expect(bCols.some((c) => c.id === bCol!.id)).toBe(true);
    expect(bCols.some((c) => c.id === aCol!.id)).toBe(false); // assertion

    // Same collection name across tenants must NOT collide.
    actAs(USER_B);
    const bCol2 = await success(createCollection("A-Windowsill"));
    expect(bCol2!.id).not.toBe(aCol!.id); // assertion
    expect(bCol2!.userId).toBe(USER_B);
  });
});
