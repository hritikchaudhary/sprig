import { captureError } from "../lib/logger";
import { migrateGarden } from "../lib/migrations";
import { Pool } from "pg";

// Deploy-time migration runner. Fails fast (non-zero exit) so a bad migration
// aborts the deploy instead of serving against a half-migrated database.
async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set — cannot run migrations.");
  }
  const pool = new Pool({ connectionString });
  try {
    await migrateGarden(pool);
  } finally {
    await pool.end();
  }
  console.log("[migrate] applied → Postgres");
}

main().catch((err) => {
  captureError(err, { scope: "migrate" });
  process.exit(1);
});
