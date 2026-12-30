import { expect, test } from "vitest";
import { sql } from "drizzle-orm";
import { unscopedDb as db } from "@/lib/db";
import { readImplicitOwner } from "@/lib/implicit-owner";

test.runIf(process.env.TEST_DATABASE_URL)(
  "only an empty database or the sole implicit owner can use the single-user bypass",
  async () => {
    await db.transaction(async (tx) => {
      // A connection-local schema lets the other suites create accounts in parallel.
      await tx.execute(sql`create temporary table "user" (id text, email text) on commit drop`);
      await tx.execute(sql`create temporary table account (id text, user_id text) on commit drop`);
      expect(await readImplicitOwner(tx)).toBeNull();
      await tx.execute(sql`insert into "user" values ('owner','owner@localhost')`);
      expect(await readImplicitOwner(tx)).toBe("owner");
      await tx.execute(sql`insert into account values ('login','owner')`);
      await expect(readImplicitOwner(tx)).rejects.toThrow("AUTH_MODE");
      await tx.execute(sql`delete from pg_temp.account`);
      await tx.execute(sql`update pg_temp."user" set email='registered@example.test'`);
      await expect(readImplicitOwner(tx)).rejects.toThrow("AUTH_MODE");
      await tx.execute(sql`insert into "user" values ('other','owner@localhost')`);
      await expect(readImplicitOwner(tx)).rejects.toThrow("AUTH_MODE");
      expect((await tx.execute(sql`select * from pg_temp."user"`)).rows).toHaveLength(2);
    });
  },
);
