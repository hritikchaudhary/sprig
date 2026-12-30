import "server-only";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import path from "node:path";
import * as schema from "@/db/schema";

const dataDir = process.env.DATA_DIR?.trim() || "./data";

const connectionString = process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/plants";

// One connection pool per process. Constructing the Pool does NOT open a
// connection until the first query, so importing this module is safe during
// the Next build phase (no page handler runs, so no query fires).
export const pool = new Pool({ connectionString });

export type DB = NodePgDatabase<typeof schema>;
// Renamed from `db` deliberately: every existing data-access site now fails to
// compile until it is reviewed and either user-scoped via @/lib/tenant or
// confirmed as system-context (AI, scheduler, seed, instrumentation) that may
// legitimately read/write across tenants. No call site is silently missed.
export const unscopedDb: DB = drizzle(pool, { schema });

export { schema };
export const DATA_DIR = dataDir;
export const IMAGES_DIR = path.join(dataDir, "images");
