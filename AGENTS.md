<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Server action error contract

Server actions and route handlers return `Result<T>` (from `lib/result.ts`) for
**expected, user-facing failures** — invalid input, missing records, upstream
service errors the user can act on. Build these with `ok(data)` / `err(message)`
and let the caller branch on `result.ok`. The `error` string is safe to surface
to the user, so keep it human-readable and free of internal detail.

Reserve `throw` for **unexpected or programmer errors** — broken invariants,
misconfiguration, bugs that should never happen in normal operation. Route those
through `captureError(err, context)` (from `lib/logger.ts`) so they are logged
(and later forwarded to observability) rather than silently swallowed. Do not
`throw` for ordinary validation or "not found" cases; return `err(...)` instead.
