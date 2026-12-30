import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Pool } from "pg";

// Drizzle creates and reads the journal before opening its own transaction.
// Keep a separate transaction for the database-wide lock so the CLI and the
// application serialize that entire sequence. Postgres releases the lock on
// rollback or disconnect as well as success. Startup uses two pool connections.
export async function migrateGarden(pool: Pool) {
  const db = drizzle(pool);
  await db.transaction(async (guard) => {
    await guard.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('sprig.migrations', 0))`);
    await migrate(db, { migrationsFolder: "./db/migrations" });
  });
}
