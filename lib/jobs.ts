import "server-only";
import { captureError, logger } from "@/lib/logger";

// The care-reminder tick runs every 15 minutes. Keep this in sync with the
// node-cron expression in lib/startup.ts so the two scheduler modes have
// identical cadence.
const CARE_TICK_QUEUE = "care-tick";
const CARE_TICK_CRON = "*/15 * * * *";

// pg-boss type is only imported for typing the module-level singleton. The
// implementation is loaded lazily inside startPgBossScheduler() so importing
// this module stays cheap (mirrors the dynamic imports in lib/startup.ts).
type PgBossInstance = import("pg-boss").PgBoss;

// Module-level singleton: a single PgBoss instance per process. Guards against
// double-start (e.g. instrumentation re-running) so we never register the
// worker or schedule twice.
let bossPromise: Promise<PgBossInstance> | null = null;

/**
 * Start the Postgres-backed (pg-boss) care-reminder scheduler.
 *
 * Unlike the in-process node-cron tick — which fires independently in EVERY
 * app instance — pg-boss persists its cron schedule in Postgres and uses
 * `SKIP LOCKED` to hand each scheduled job to exactly ONE worker. That is the
 * whole point: with N horizontally-scaled instances, the 15-minute tick runs
 * once, not N times. pg-boss owns its own schema, migrations, and locking.
 *
 * Idempotent: repeated calls return the same singleton.
 */
export async function startPgBossScheduler(): Promise<PgBossInstance> {
  if (bossPromise) return bossPromise;

  bossPromise = (async () => {
    const { PgBoss } = await import("pg-boss");
    const { runTick } = await import("@/lib/scheduler");

    const connectionString =
      process.env.DATABASE_URL ??
      "postgres://postgres:postgres@localhost:5432/plants";

    const boss = new PgBoss(connectionString);

    // pg-boss emits 'error' for internal/background failures (maintenance,
    // cron monitor, etc.) that are not tied to a single job. Route them
    // through the same observability seam as everything else.
    boss.on("error", (err) => {
      captureError(err, { scope: "pgboss", phase: "internal" });
    });

    await boss.start();

    // Queues must exist before workers attach or schedules fire (pg-boss v10+).
    await boss.createQueue(CARE_TICK_QUEUE);

    // The handler receives a batch (array) of jobs; the care tick is a
    // singleton cron job so there is normally exactly one. We invoke runTick()
    // once per delivery regardless of batch size — runTick is system-wide and
    // already multi-tenant, so it must not be called per-job.
    await boss.work(CARE_TICK_QUEUE, async (jobs) => {
      try {
        const r = await runTick();
        if (r.reminders.sent > 0 || r.digest || r.weekly || r.custom > 0) {
          logger.info({ tick: r, jobs: jobs.length }, "[pgboss] tick");
        }
      } catch (err) {
        // Surface to the worker so pg-boss records the failure and retries per
        // queue policy, but also log it through our own seam.
        captureError(err, { scope: "pgboss", phase: "tick" });
        throw err;
      }
    });

    // Register (or update) the cron schedule. pg-boss stores this in Postgres
    // and a single elected instance enqueues the job on each cron boundary, so
    // calling schedule() from every instance is safe and idempotent.
    await boss.schedule(CARE_TICK_QUEUE, CARE_TICK_CRON);

    logger.info("[jobs] pg-boss scheduler started");
    return boss;
  })();

  try {
    return await bossPromise;
  } catch (err) {
    // Reset the singleton so a later retry can re-attempt start-up rather than
    // forever resolving the same rejected promise.
    bossPromise = null;
    captureError(err, { scope: "pgboss", phase: "start" });
    throw err;
  }
}
