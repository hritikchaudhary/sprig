import { captureError } from "../lib/logger";
/**
 * One-time DATA migration: OLD SQLite database  →  NEW Postgres database.
 *
 * The Drizzle migrations (`npm run db:migrate`) create the PostgreSQL schema. This script
 * only copies rows across, applying the handful of representation changes that
 * differ between the two engines.
 *
 * Usage:
 *   tsx scripts/migrate-data.ts [path-to-sqlite-db] [--owner=<id>] [--force]
 *
 *   - path-to-sqlite-db  defaults to ./data/db/plants.db
 *   - DATABASE_URL        target Postgres connection string (required)
 *   - OWNER_USER_ID       (env) owner user id stamped onto every copied
 *                         per-user row (see Multi-tenancy below). May also be
 *                         supplied as --owner=<id> on the CLI (CLI wins).
 *   - --force             proceed even if the target already has data
 *                         (this TRUNCATEs the destination tables first)
 *
 * Multi-tenancy:
 *   Every per-user table now carries a nullable `user_id` column. When an owner
 *   user id is provided (via OWNER_USER_ID env or --owner=<id>), this script
 *   stamps user_id = <owner> onto EVERY copied row in EVERY per-user table —
 *   that is, all tables in COPY_PLAN except `species`, which is global and has
 *   no user_id column. If no owner is provided, user_id is left null and a
 *   later backfill assigns ownership; a clear notice is printed in that case.
 *
 * Notes on representation differences (SQLite → Postgres):
 *   - BOOLEAN columns are stored as 0/1 integers in SQLite; Postgres/drizzle
 *     wants real booleans. Converted with Boolean(value); null stays null.
 *   - JSON columns (species.care_profile, species.common_issues) are TEXT in
 *     SQLite but jsonb in Postgres. JSON.parse the string; objects pass
 *     through; null stays null.
 *   - Timestamps are integer epoch-milliseconds in BOTH engines → passed
 *     through unchanged.
 *   - schedules.seasonal_adjust_pct existed in the old SQLite schema but was
 *     dropped from the new schema. It is never copied (any source column with
 *     no matching destination column is silently ignored — see remapRow()).
 *
 * Why not import "@/lib/db"? It is marked "server-only" and eagerly creates a
 * pool + ensures image dirs. We build our own Pool here instead.
 */
import { DatabaseSync } from "node:sqlite";
import { Pool } from "pg";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { getTableColumns } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import path from "node:path";
import fs from "node:fs";

import * as schema from "@/db/schema";

/* ------------------------------------------------------------------ *
 * Table copy order — FK-safe (parents before children).
 * ------------------------------------------------------------------ */
const COPY_PLAN: { name: string; table: PgTable }[] = [
  { name: "settings", table: schema.settings },
  { name: "rooms", table: schema.rooms },
  { name: "species", table: schema.species },
  { name: "plants", table: schema.plants },
  { name: "photos", table: schema.photos },
  { name: "notes", table: schema.notes },
  { name: "tags", table: schema.tags },
  { name: "plant_tags", table: schema.plantTags },
  { name: "collections", table: schema.collections },
  { name: "plant_collections", table: schema.plantCollections },
  { name: "schedules", table: schema.schedules },
  { name: "care_log", table: schema.careLog },
  { name: "tasks", table: schema.tasks },
  { name: "provider_credentials", table: schema.providerCredentials },
  { name: "provider_routing", table: schema.providerRouting },
  { name: "notifications_sent", table: schema.notificationsSent },
  { name: "audit_log", table: schema.auditLog },
];

/* ------------------------------------------------------------------ *
 * Multi-tenancy — which copied tables are GLOBAL (no user_id column).
 * Every other table in COPY_PLAN is per-user and gets user_id stamped
 * when an owner is provided. Keep this in sync with the schema: only
 * `species` is global; settings, rooms, plants, photos, notes,
 * schedules, care_log, tasks, tags, plant_tags, collections,
 * plant_collections, provider_credentials, provider_routing,
 * audit_log and notifications_sent are all per-user.
 * ------------------------------------------------------------------ */
const GLOBAL_TABLES = new Set<string>(["species"]);

/** The drizzle insert key for the per-user owner column. */
const USER_ID_KEY = "userId";

/* ------------------------------------------------------------------ *
 * Per-column transforms, keyed by SOURCE (snake_case DB) column name.
 * Each transform is scoped to its table to avoid collisions (e.g. a
 * column called "enabled" appears in several tables).
 * ------------------------------------------------------------------ */
type Transform = (v: unknown) => unknown;

/** SQLite 0/1 integer → JS boolean. null passes through untouched. */
const toBool: Transform = (v) => (v == null ? null : Boolean(v));

/** SQLite TEXT (or already-parsed object) → JS object for jsonb. */
const toJson: Transform = (v) => {
  if (v == null) return null;
  if (typeof v === "string") {
    const trimmed = v.trim();
    if (trimmed === "") return null;
    try {
      return JSON.parse(trimmed);
    } catch (err) {
      throw new Error(`failed to JSON.parse value: ${trimmed.slice(0, 120)}`, {
        cause: err,
      });
    }
  }
  // Already an object/array/number/boolean — pass through for jsonb.
  return v;
};

const TRANSFORMS: Record<string, Record<string, Transform>> = {
  settings: {
    digest_enabled: toBool,
    weekly_digest_enabled: toBool,
    auto_optimize_enabled: toBool,
    notify_water: toBool,
    notify_fertilize: toBool,
    notify_repot: toBool,
    notify_prune: toBool,
    notify_mist: toBool,
    notify_rotate: toBool,
    notify_custom: toBool,
  },
  species: {
    care_profile: toJson,
    common_issues: toJson,
  },
  schedules: {
    enabled: toBool,
  },
  provider_credentials: {
    enabled: toBool,
  },
  provider_routing: {
    streaming: toBool,
  },
  audit_log: {
    success: toBool,
  },
};

const INSERT_BATCH = 500;

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

/**
 * Build a map from SOURCE db column name (snake_case) → drizzle insert key
 * (the JS property name). Drizzle's `.values()` API is keyed by the JS
 * property name, NOT the underlying DB column name, so we must remap.
 *
 * A source column with no matching destination key is intentionally absent
 * from this map and therefore dropped (this is how seasonal_adjust_pct, and
 * any other stale columns, are discarded).
 */
function dbNameToInsertKey(table: PgTable): Map<string, string> {
  const out = new Map<string, string>();
  for (const [jsKey, col] of Object.entries(getTableColumns(table))) {
    out.set((col as { name: string }).name, jsKey);
  }
  return out;
}

/**
 * Convert a raw SQLite row (keyed by snake_case db column) into a drizzle
 * insert object (keyed by JS property name), applying per-column transforms.
 * Unknown source columns are skipped.
 *
 * Multi-tenancy: when `ownerUserId` is provided and the table is per-user
 * (not in GLOBAL_TABLES), stamp user_id = ownerUserId onto the row. The old
 * SQLite source has no user_id column, so this is always an addition; when
 * ownerUserId is null the field is left absent and the column defaults to null.
 */
function remapRow(
  tableName: string,
  raw: Record<string, unknown>,
  keyMap: Map<string, string>,
  ownerUserId: string | null,
): Record<string, unknown> {
  const transforms = TRANSFORMS[tableName];
  const obj: Record<string, unknown> = {};
  for (const [dbCol, rawVal] of Object.entries(raw)) {
    const insertKey = keyMap.get(dbCol);
    if (insertKey === undefined) continue; // dropped / unknown column
    const t = transforms?.[dbCol];
    obj[insertKey] = t ? t(rawVal) : rawVal;
  }
  if (ownerUserId !== null && !GLOBAL_TABLES.has(tableName)) {
    obj[USER_ID_KEY] = ownerUserId;
  }
  return obj;
}

/** Does the source SQLite db contain a table with this name? */
function sourceHasTable(sqlite: DatabaseSync, name: string): boolean {
  const row = sqlite
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type IN ('table','view') AND name = ?",
    )
    .get(name);
  return Boolean(row);
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/* ------------------------------------------------------------------ *
 * Main
 * ------------------------------------------------------------------ */
async function main() {
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const positional = args.filter((a) => !a.startsWith("--"));
  const sqlitePath = path.resolve(positional[0] ?? "./data/db/plants.db");

  // Owner user id for multi-tenancy. CLI (--owner=<id>) overrides env
  // (OWNER_USER_ID). Empty/whitespace-only values are treated as "not set".
  const ownerArg = args.find((a) => a.startsWith("--owner="))?.slice("--owner=".length);
  const ownerRaw = ownerArg ?? process.env.OWNER_USER_ID;
  const ownerUserId = ownerRaw && ownerRaw.trim() !== "" ? ownerRaw.trim() : null;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set — cannot connect to Postgres.");
  }
  if (!fs.existsSync(sqlitePath)) {
    throw new Error(`SQLite source not found: ${sqlitePath}`);
  }

  // Node opens an existing file read-only and refuses to create a missing one.
  const sqlite = new DatabaseSync(sqlitePath, { readOnly: true });
  console.log("[migrate-data] source SQLite file opened read-only");
  console.log("[migrate-data] Target is the PostgreSQL database configured by DATABASE_URL.");
  if (force) console.log("[migrate-data] --force: target tables WILL be truncated");
  if (ownerUserId !== null) {
    console.log("[migrate-data] Assigning per-user rows to the specified owner.");
  } else {
    console.log(
      "[migrate-data] No owner selected. Per-user rows will be copied with user_id=NULL. " +
        "Verify ownership before assigning these rows.",
    );
  }

  // Target — own Pool (deliberately NOT importing @/lib/db, which is
  // server-only and has import side effects).
  const pool = new Pool({ connectionString });
  const db: NodePgDatabase<typeof schema> = drizzle(pool, { schema });

  const counts: Record<string, number> = {};

  try {
    // An empty or unrelated SQLite file must never trigger a forced replacement.
    if (force && (!sourceHasTable(sqlite, "plants") || !sourceHasTable(sqlite, "settings"))) {
      console.error("[migrate-data] Expected a Sprig database with plants and settings. Nothing was copied.");
      process.exitCode = 1;
      return;
    }
    // ---- Guard against double-import -------------------------------------
    // If the destination already holds data in the two "anchor" tables and
    // --force was not passed, bail out loudly rather than duplicating rows.
    const existingPlants = await pool.query<{ n: string }>(
      "SELECT count(*)::int AS n FROM plants",
    );
    const existingSettings = await pool.query<{ n: string }>(
      "SELECT count(*)::int AS n FROM settings",
    );
    const plantCount = Number(existingPlants.rows[0]?.n ?? 0);
    const settingsCount = Number(existingSettings.rows[0]?.n ?? 0);

    if (!force && (plantCount > 0 || settingsCount > 0)) {
      console.error(
        `[migrate-data] ABORT: target already has data ` +
          `(plants=${plantCount}, settings=${settingsCount}). ` +
          `Re-run with --force to TRUNCATE and re-import.`,
      );
      process.exitCode = 1;
      return;
    }

    // ---- Copy, all-or-nothing, inside one transaction --------------------
    await db.transaction(async (tx) => {
      if (force) {
        // Single TRUNCATE ... CASCADE clears every destination table and
        // resets the slate; order doesn't matter with CASCADE.
        const allTables = COPY_PLAN.map((p) => `"${p.name}"`).join(", ");
        await tx.execute(`TRUNCATE ${allTables} CASCADE`);
        console.log("[migrate-data] truncated all target tables");
      }

      for (const { name, table } of COPY_PLAN) {
        if (!sourceHasTable(sqlite, name)) {
          console.warn(`[migrate-data] ${name}: not present in source — skipped`);
          counts[name] = 0;
          continue;
        }

        const rawRows = sqlite.prepare(`SELECT * FROM "${name}"`).all();

        if (rawRows.length === 0) {
          console.log(`[migrate-data] ${name}: 0 rows`);
          counts[name] = 0;
          continue;
        }

        const keyMap = dbNameToInsertKey(table);
        const mapped = rawRows.map((r) => remapRow(name, r, keyMap, ownerUserId));

        let inserted = 0;
        for (const batch of chunk(mapped, INSERT_BATCH)) {
          await tx.insert(table).values(batch);
          inserted += batch.length;
        }
        counts[name] = inserted;
        console.log(`[migrate-data] ${name}: ${inserted} rows`);
      }
    });

    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    console.log(`[migrate-data] DONE — ${total} rows copied across ${COPY_PLAN.length} tables`);
  } finally {
    sqlite.close();
    await pool.end();
  }
}

main().catch((err) => {
  captureError(err, { scope: "migrate-data" });
  process.exit(1);
});
