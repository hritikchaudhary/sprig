import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Client, Pool } from "pg";
import { expect, test } from "vitest";
import { migrateGarden } from "@/lib/migrations";

// Exercise the documented utility as a process. It must only see a disposable
// target and the synthetic file in this worker's temporary garden.
test.runIf(process.env.TEST_DATABASE_URL)(
  "legacy import reads SQLite without changing it and copies one owner's garden atomically",
  async () => {
    const base = new URL(process.env.TEST_DATABASE_URL!); // checked by global-setup
    const name = "sprig_test_import_" + randomUUID().replaceAll("-", "");
    const admin = new Client({ connectionString: base.href });
    const destination = new URL("/" + name, base).href;
    const target = new Pool({ connectionString: destination });
    const source = join(process.env.DATA_DIR!, "legacy.db");
    const run = (path: string, ...options: string[]) =>
      spawnSync(
        process.execPath,
        ["--import", "tsx", "scripts/migrate-data.ts", path, "--owner=garden-owner", ...options],
        {
          env: { PATH: process.env.PATH, NODE_ENV: "test", DATABASE_URL: destination },
          encoding: "utf8",
          timeout: 15000,
        },
      );
    let created = false;
    try {
      await admin.connect();
      await admin.query("CREATE DATABASE " + name);
      created = true;
      expect((await target.query("SELECT current_database() AS db")).rows[0].db).toBe(name);
      await migrateGarden(target);
      expect(run(source).status).toBe(1);
      expect(existsSync(source)).toBe(false);

      const db = new DatabaseSync(source);
      try {
        db.exec(`
          CREATE TABLE settings (id TEXT, ai_enabled INTEGER, digest_enabled INTEGER);
          INSERT INTO settings VALUES ('preferences', 0, 1);
          CREATE TABLE species (id TEXT, canonical_name TEXT, care_profile TEXT);
          INSERT INTO species VALUES ('olive', 'Olea europaea', '{"water":7}');
          CREATE TABLE plants (id TEXT, nickname TEXT, species_id TEXT, archived_at INTEGER);
          INSERT INTO plants VALUES ('tree', 'Olive', 'olive', 1893400000000);
          CREATE TABLE schedules (id TEXT, plant_id TEXT, task_type TEXT, interval_days INTEGER,
                                  enabled INTEGER, next_due_at INTEGER, seasonal_adjust_pct INTEGER);
          INSERT INTO schedules VALUES ('care', 'missing', 'water', 7, 0, 1893500000000, 10);
        `);
      } finally {
        db.close();
      }
      await target.query(
        `INSERT INTO "user"(id, name, email) VALUES ('garden-owner', 'Owner', 'owner@example.test')`,
      );
      // A bad schedule reference must roll back the earlier plant and settings inserts.
      expect(run(source).status).toBe(1);
      for (const table of ["settings", "plants", "species"]) {
        expect((await target.query(`SELECT id FROM ${table}`)).rows).toEqual([]);
      }
      const repaired = new DatabaseSync(source);
      try {
        repaired.exec("UPDATE schedules SET plant_id = 'tree'");
      } finally {
        repaired.close();
      }
      const original = readFileSync(source);
      const result = run(source);
      expect(result.status).toBe(0);
      expect(result.stdout).not.toContain("garden-owner");
      expect((await target.query("SELECT ai_enabled, digest_enabled, user_id FROM settings")).rows).toEqual([
        { ai_enabled: false, digest_enabled: true, user_id: "garden-owner" },
      ]);
      expect(run(source).status).toBe(1); // populated target stays intact
      const unrelated = join(process.env.DATA_DIR!, "empty.db");
      new DatabaseSync(unrelated).close();
      expect(run(unrelated, "--force").status).toBe(1);
      expect(readFileSync(source)).toEqual(original);
      const joined = await target.query(`
        SELECT p.nickname, p.archived_at, sp.care_profile, s.enabled, s.next_due_at, s.interval_days
        FROM plants p JOIN species sp ON sp.id = p.species_id
        JOIN schedules s ON s.plant_id = p.id AND s.user_id = p.user_id
        WHERE p.user_id = 'garden-owner'
      `);
      expect(joined.rows).toEqual([
        {
          nickname: "Olive",
          archived_at: "1893400000000",
          care_profile: { water: 7 },
          enabled: false,
          next_due_at: "1893500000000",
          interval_days: 7,
        },
      ]);
    } finally {
      await target.end();
      try {
        if (created) await admin.query("DROP DATABASE " + name);
      } finally {
        await admin.end();
      }
    }
  },
  70000,
);
