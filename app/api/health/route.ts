import { sql } from "drizzle-orm";
import { captureError } from "@/lib/logger";
import { unscopedDb } from "@/lib/db";
import { err } from "@/lib/result";

// This is intentionally public for container probes. Never expose account
// state, counts, provider availability or recent activity.
export async function GET() {
  try {
    await unscopedDb.execute(sql`select 1`);
    return Response.json({ ok: true, db: "ok" }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    captureError(new Error("Database unavailable"), { scope: "health" });
    return Response.json(err("Health check failed."), { status: 503 });
  }
}
