/**
 * recomputeNextDueAt checks an owned schedule before recalculating its due date.
 * read the schedule, apply the seasonal/weather-adjusted interval, and write the
 * new nextDueAt + lastCompletedAt back. The pure math (seasonalMultiplier,
 * clampInterval) is unit-tested in test/lib/schedule.test.ts; this INTEGRATION
 * test pins the read→compute→write loop against a real Postgres.
 *
 * Determinism: we use task types whose seasonalMultiplier is always 1.0 (every
 * type except water/fertilize/mist) and never "water" — so no current-date
 * dependence and no weather network call. That isolates the orchestration from
 * the season/weather inputs, which have their own unit tests.
 *
 * Runs only against the guarded TEST_DATABASE_URL. CI requires this suite.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const { DB_URL } = vi.hoisted(() => {
  const url = process.env.TEST_DATABASE_URL ?? "";
  if (url) process.env.DATABASE_URL = url;
  return { DB_URL: url };
});

const HAS_DB = DB_URL.length > 0;
const suite = HAS_DB ? describe : describe.skip;
if (!HAS_DB) {

  console.log(
    "[schedule-recompute] SKIPPED — set TEST_DATABASE_URL to a " +
      "Postgres test database to run the scheduling integration suite.",
  );
}

import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { eq, inArray } from "drizzle-orm";
import * as schema from "@/db/schema";
import { user } from "@/db/auth-schema";
import { ONE_DAY, recomputeNextDueAt } from "@/lib/schedule";

const pool = new Pool({ connectionString: DB_URL });
const db = drizzle(pool, { schema });

const RUN = `sched-recompute-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const USER = `${RUN}-U`;
const PLANT = `${RUN}-P`;

async function insertSchedule(opts: {
  id: string;
  taskType: (typeof schema.taskTypes)[number];
  intervalDays: number;
}) {
  await db.insert(schema.schedules).values({
    id: opts.id,
    userId: USER,
    plantId: PLANT,
    taskType: opts.taskType,
    intervalDays: opts.intervalDays,
    // Seed a sentinel nextDueAt so we can prove recompute overwrites it.
    nextDueAt: 0,
  });
}

async function readSchedule(id: string) {
  const [row] = await db
    .select()
    .from(schema.schedules)
    .where(eq(schema.schedules.id, id));
  return row;
}

suite("recomputeNextDueAt", () => {
  beforeAll(async () => {
    await migrate(db, { migrationsFolder: "./db/migrations" });
    await db
      .insert(user)
      .values({ id: USER, name: USER, email: `${USER}@example.test`, emailVerified: true })
      .onConflictDoNothing();
    await db
      .insert(schema.plants)
      .values({ id: PLANT, userId: USER, nickname: "Recompute-Subject" })
      .onConflictDoNothing();
  });

  afterAll(async () => {
    // Cascades to the plant + its schedules via FK onDelete: cascade.
    await db.delete(user).where(inArray(user.id, [USER]));
    await pool.end();
  });

  it("sets nextDueAt = completedAt + interval days and stamps lastCompletedAt", async () => {
    const id = `${RUN}-rotate`;
    await insertSchedule({ id, taskType: "rotate", intervalDays: 10 });

    const completedAt = 1_700_000_000_000; // fixed instant, no date dependence
    await recomputeNextDueAt(id, completedAt, USER);

    const row = await readSchedule(id);
    // rotate has a neutral seasonal multiplier and no weather, so the interval
    // is applied verbatim.
    expect(row?.nextDueAt).toBe(completedAt + 10 * ONE_DAY);
    expect(row?.lastCompletedAt).toBe(completedAt);
  });

  it("clamps an out-of-range interval to the task-type maximum", async () => {
    const id = `${RUN}-rotate-clamp`;
    // rotate bounds are [3, 365]; 400 must clamp down to 365.
    await insertSchedule({ id, taskType: "rotate", intervalDays: 400 });

    const completedAt = 1_700_000_000_000;
    await recomputeNextDueAt(id, completedAt, USER);

    const row = await readSchedule(id);
    expect(row?.nextDueAt).toBe(completedAt + 365 * ONE_DAY);
  });

  it("ignores mismatched owners even with a valid schedule id", async () => {
    const id = `${RUN}-wrong-owner`;
    await insertSchedule({ id, taskType: "rotate", intervalDays: 7 });
    const before = await readSchedule(id);
    await recomputeNextDueAt(id, 1_700_000_000_000, USER + "-other");
    expect(await readSchedule(id)).toEqual(before);
  });

  it("is a no-op for an unknown schedule id (no throw)", async () => {
    await expect(
      recomputeNextDueAt(`${RUN}-does-not-exist`, 1_700_000_000_000, USER),
    ).resolves.toBeUndefined();
  });
});
