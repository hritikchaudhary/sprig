import { captureError, logger } from "@/lib/logger";
import { getKey } from "./ai/crypto";
import { isSingleUser } from "./mode";
import { authConfig } from "./auth-config";

// Standalone Next can keep accepting requests after register rejects. A
// supervisor needs a nonzero exit, not a running process returning only 500s.
// Only pass operator guidance here, never a driver error or its query string.
function fatalStartup(error: unknown, message: string, phase = "start"): never {
  captureError(error, { scope: "instrumentation", phase });
  if (process.env.NODE_ENV === "production") {
    logger.fatal(message);
    process.exit(1);
  }
  throw new Error(message);
}

export async function startNode() {
  try {
    authConfig();
    getKey();
    if (!process.env.DATABASE_URL?.trim()) throw new Error("Set DATABASE_URL before starting Sprig.");
  } catch (error) {
    // These checks only throw fixed messages describing missing settings.
    fatalStartup(error, error instanceof Error ? error.message : "Check the Sprig configuration.");
  }

  if ((process.env.STORAGE_DRIVER?.trim() || "local") === "local") {
    try {
      const path = await import("node:path");
      const fs = await import("node:fs");
      const dataDir = process.env.DATA_DIR?.trim() || "./data";
      fs.mkdirSync(path.join(dataDir, "images"), { recursive: true });
    } catch (error) {
      fatalStartup(error, "Cannot initialize local images. Check the DATA_DIR mount and permissions.");
    }
  }

  // Validate the driver before migration. Constructing an S3 client checks
  // configuration locally and makes no requests to the bucket.
  try {
    await import("./storage");
  } catch (error) {
    fatalStartup(error, "Check STORAGE_DRIVER (local or s3) and the required S3 settings.");
  }

  // Share the migration lock with concurrent boots and the CLI.
  try {
    const { pool } = await import("@/lib/db");
    const { migrateGarden } = await import("./migrations");
    await migrateGarden(pool);
    logger.info("[instrumentation] migrations applied");
  } catch (error) {
    fatalStartup(
      error,
      "Database migration failed. Check DATABASE_URL and the migration files.",
      "migration",
    );
  }

  if (isSingleUser()) {
    try {
      const { readImplicitOwner } = await import("./implicit-owner");
      await readImplicitOwner();
    } catch (error) {
      fatalStartup(
        error,
        "Cannot verify a single owner. Check AUTH_MODE and the original database settings.",
      );
    }
  }

  // Seed shared defaults without invoking request-scoped server actions.
  try {
    const { seedDefaultProviders } = await import("@/lib/seed");
    await seedDefaultProviders();
    logger.info("[instrumentation] routing matrix ensured");
  } catch (err) {
    captureError(err, { scope: "instrumentation", phase: "seed" });
  }

  // Start the 15-minute care reminder tick. Two modes:
  //   - pgboss: Postgres-backed cron. Only ONE instance fires each tick, so
  //     this is the scale-safe choice for horizontally-scaled / managed deploys.
  //   - node-cron (default): in-process tick. Zero-config and correct for a
  //     single self-host container, but every instance would fire it — never
  //     run more than one instance in this mode.
  const usePgBoss = process.env.SCHEDULER === "pgboss" || process.env.PLANTS_MODE === "managed";

  if (usePgBoss) {
    try {
      const { startPgBossScheduler } = await import("@/lib/jobs");
      await startPgBossScheduler();
      logger.info("[instrumentation] scheduler started (pgboss)");
    } catch (err) {
      captureError(err, { scope: "instrumentation", phase: "scheduler-init" });
    }
  } else {
    try {
      const cron = (await import("node-cron")).default;
      const { runTick } = await import("@/lib/scheduler");
      cron.schedule("*/15 * * * *", async () => {
        try {
          const r = await runTick();
          if (r.reminders.sent > 0 || r.digest || r.weekly || r.custom > 0) {
            logger.info({ tick: r }, "[cron] tick");
          }
        } catch (err) {
          captureError(err, { scope: "cron", phase: "tick" });
        }
      });
      logger.info("[instrumentation] scheduler started (node-cron)");
    } catch (err) {
      captureError(err, { scope: "instrumentation", phase: "cron-init" });
    }
  }
}
