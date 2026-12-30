import { randomUUID } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, test } from "vitest";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

// Build a real pre-upgrade database. Applying CREATE statements from a current
// schema snapshot would miss the data transformations we need to check.
test.runIf(process.env.TEST_DATABASE_URL)(
  "0009 upgrades preserve conflicting settings and repair only verified schedule owners",
  async () => {
    const base = new URL(process.env.TEST_DATABASE_URL!); // validated in global-setup
    const name = "sprig_upgrade_" + randomUUID().replaceAll("-", "");
    const admin = new Client({ connectionString: base.href });
    const target = new Client({ connectionString: new URL("/" + name, base).href });
    const old = mkdtempSync(join(tmpdir(), "sprig-0009-"));
    let created = false;
    try {
      const journalPath = "meta/_journal.json";
      const current = "./db/migrations";
      const journal = JSON.parse(readFileSync(join(current, journalPath), "utf8"));
      journal.entries = journal.entries.filter(({ idx }: { idx: number }) => idx <= 9);
      expect(journal.entries).toHaveLength(10);
      mkdirSync(join(old, "meta"));
      writeFileSync(join(old, journalPath), JSON.stringify(journal));
      for (const { tag } of journal.entries) cpSync(join(current, tag + ".sql"), join(old, tag + ".sql"));
      await admin.connect();
      expect((await admin.query("SELECT current_database() AS db")).rows[0].db).toBe(base.pathname.slice(1));
      await admin.query("CREATE DATABASE " + name);
      created = true;
      await target.connect();
      expect((await target.query("SELECT current_database() AS db")).rows[0].db).toBe(name);
      const db = drizzle(target);
      await migrate(db, { migrationsFolder: old });
      await target.query(`
      INSERT INTO "user"(id,name,email) VALUES ('a','A','a@example.test'),('b','B','b@example.test'),('c','C','c@example.test');
      INSERT INTO settings(id,user_id,onboarded_at,updated_at,home_city,ai_enabled) VALUES
        ('older','a',1,10,'Alpha',true),('newer','a',NULL,20,'Beta',false),
        ('first','b',NULL,30,'Gamma',true),('last','b',NULL,30,'Delta',true),
        ('unowned',NULL,NULL,40,'Echo',true);
      INSERT INTO plants(id,user_id,nickname) VALUES ('p','a','Fern'),('q',NULL,'Unowned'),('r','b','Moss');
      INSERT INTO schedules(id,plant_id,user_id,task_type,interval_days,next_due_at)
        VALUES ('s','p',NULL,'water',19,123),('t','q',NULL,'rotate',4,456),('u','r','a','mist',2,789)
    `);
      await migrate(db, { migrationsFolder: current });
      await migrate(db, { migrationsFolder: current });
      const rows = async (sql: string) => (await target.query(sql)).rows;
      expect(await rows("SELECT id,ai_enabled,home_city FROM settings ORDER BY id")).toEqual([
        { id: "first", ai_enabled: true, home_city: "Gamma" },
        { id: "older", ai_enabled: false, home_city: "Alpha" },
        { id: "unowned", ai_enabled: true, home_city: "Echo" },
      ]);
      expect(
        await rows(
          "SELECT id,ai_enabled,preference_rank::int AS rank FROM settings_recovery_0010 ORDER BY id",
        ),
      ).toEqual([
        { id: "first", ai_enabled: true, rank: 1 },
        { id: "last", ai_enabled: true, rank: 2 },
        { id: "newer", ai_enabled: false, rank: 2 },
        { id: "older", ai_enabled: true, rank: 1 },
      ]);
      expect(
        await rows("SELECT user_id,interval_days,next_due_at::int AS due FROM schedules ORDER BY id"),
      ).toEqual([
        { user_id: "a", interval_days: 19, due: 123 },
        { user_id: null, interval_days: 4, due: 456 },
        { user_id: "a", interval_days: 2, due: 789 },
      ]);
      await expect(target.query("INSERT INTO settings(user_id) VALUES ('a')")).rejects.toMatchObject({
        code: "23505",
        constraint: "settings_owner_unique",
      });
      const defaults = await rows("INSERT INTO settings(user_id) VALUES ('c'),(NULL) RETURNING id");
      expect(new Set(defaults.map((row) => row.id)).size).toBe(2);
      const prior = (await rows("SELECT revision FROM schedules WHERE id='s'"))[0].revision;
      expect(prior).toBeTruthy();
      expect(
        (await rows("UPDATE schedules SET next_due_at=321 WHERE id='s' RETURNING revision"))[0].revision,
      ).not.toBe(prior);
    } finally {
      rmSync(old, { recursive: true, force: true });
      await target.end();
      try {
        if (created) await admin.query("DROP DATABASE " + name);
      } finally {
        await admin.end();
      }
    }
  },
  30000,
);
