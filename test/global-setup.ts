import { testDatabase } from "../scripts/test-database.mjs";
import { migrateGarden } from "../lib/migrations";
import { Pool } from "pg";

// Run the same guarded migration as a cold start before parallel workers open
// the shared test database. Never migrate the application's DATABASE_URL.
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "";
  if (!url && process.env.CI) throw new Error("CI requires TEST_DATABASE_URL");
  if (!url) return; // no DB configured → the integration suites skip themselves
  testDatabase(url, process.env.DATABASE_URL);
  const pool = new Pool({ connectionString: url });
  try {
    await migrateGarden(pool);
  } finally {
    await pool.end();
  }
}
