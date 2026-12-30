import { timingSafeEqual } from "node:crypto";
import { collectDefaultMetrics, Registry } from "prom-client";
import { captureError } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Prometheus text exposition format version pinned by the spec.
const CONTENT_TYPE = "text/plain; version=0.0.4; charset=utf-8";

// Module-level registry so default metrics are collected exactly once for the
// lifetime of the server process, regardless of how many times this route runs.
const register = new Registry();
collectDefaultMetrics({ register });

/**
 * Constant-time comparison of the provided header against the configured
 * secret. Avoids leaking length/timing information. `timingSafeEqual` throws
 * when buffer lengths differ, so guard that case explicitly.
 */
function secretMatches(provided: string | null, expected: string): boolean {
  if (provided === null) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function GET(request: Request) {
  const expected = process.env.PLANTS_METRICS_SECRET;
  if (expected) {
    const provided = request.headers.get("x-metrics-secret");
    if (!secretMatches(provided, expected)) {
      return new Response("Unauthorized", { status: 401 });
    }
  }

  try {
    const body = await register.metrics();
    return new Response(body, {
      status: 200,
      headers: { "Content-Type": CONTENT_TYPE },
    });
  } catch (err) {
    captureError(err, { scope: "metrics" });
    return new Response("Failed to collect metrics", { status: 500 });
  }
}
