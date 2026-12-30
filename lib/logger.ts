// Plain JSON only. Worker transports are incompatible with the Next bundler.
import pino from "pino";

export const logger = pino({ level: process.env.LOG_LEVEL || "info", base: null });

// Database and SDK exceptions routinely contain the query, input, endpoint or
// response body. Keep only known operational codes and application metadata.
const codes = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "ECONNRESET",
  "ETIMEDOUT",
  "EACCES",
  "ENOENT",
  "ENOSPC",
  "23502",
  "23503",
  "23505",
  "23514",
  "28P01",
  "3D000",
  "40001",
  "40P01",
  "42501",
  "42P01",
  "53300",
  "57P01",
]);
const scopes = new Set([
  "health",
  "metrics",
  "backup.export",
  "backup.restore",
  "ntfy.send",
  "audit",
  "instrumentation",
  "cron",
  "pgboss",
  "push.vapid",
  "push.send.exhausted",
  "push.send",
  "push.sendWebPush",
  "push.subscribe",
  "push.unsubscribe",
  "push.test",
  "plants.insert",
  "plants.cleanup",
  "plants.estimate",
  "photos.insert",
  "photos.cleanup",
  "weather",
  "weather.forecast",
  "request",
  "migrate",
  "migrate-data",
]);
const phases = new Set([
  "migration",
  "seed",
  "scheduler-init",
  "tick",
  "cron-init",
  "internal",
  "start",
  "render",
  "route",
  "action",
  "proxy",
]);

function failureCode(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && codes.has(code) ? code : undefined;
}

export function captureError(
  error: unknown,
  context: {
    scope?: string;
    phase?: string;
    status?: number;
  } = {},
): void {
  const { scope, phase, status } = context;
  logger.error(
    {
      scope: scope && scopes.has(scope) ? scope : "application",
      phase: phase && phases.has(phase) ? phase : undefined,
      status:
        typeof status === "number" && Number.isInteger(status) && status >= 100 && status <= 599
          ? status
          : undefined,
      code: failureCode(error) ?? (error instanceof Error ? failureCode(error.cause) : undefined),
      kind: error instanceof TypeError ? "TypeError" : error instanceof RangeError ? "RangeError" : "Error",
    },
    "Sprig operation failed",
  );
}
