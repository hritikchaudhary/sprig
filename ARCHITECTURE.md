# Architecture

[Run Sprig](README.md) · [Set up a development checkout](CONTRIBUTING.md) · [Review the action contract](AGENTS.md)

Sprig is a Node 24 application with Next.js 16 App Router, React 19, strict TypeScript, Tailwind v4, Radix and Vaul. The standalone image serves pages, server actions, route handlers and a scheduler. PostgreSQL is the source of truth. Image bytes live on disk or in an S3-compatible store.

## Request lifecycle

```text
Browser → proxy.ts → app/**/page.tsx       → lib/queries.ts
                   → lib/actions/*         → domain functions and transactions
                   → app/**/route.ts       → HTTP, images, ZIP and chat streams
                                                    ↓
                                      lib/db.ts → Drizzle → PostgreSQL
```

- `proxy.ts` applies request protections and a preliminary cookie check. Public endpoints and the separately guarded, bounded multipart import have specific handling. The cookie check alone cannot authorize a request.
- `lib/tenant.ts` verifies the session in multi-user mode or resolves a single implicit owner. Every action, route and query must check its own authorization. `lib/db.ts` exports `unscopedDb` with no automatic owner filter. Join both sides of a relation to the owner before reading, linking or deleting. `lib/garden-ownership.ts` checks for unsafe links before destructive changes.
- `app/layout.tsx` renders the saved theme, garden time zone and signed-in display fields. `components/AppShell.tsx` owns navigation. `ServiceWorkerRegister` clears stale tabs after sign-out and rechecks the account when another authenticated document opens. `public/sw.js` limits persistent caching to public icons.
- Server actions and JSON routes use `Result<T>` from [lib/result.ts](lib/result.ts). Return `ok(data)` or safe `err(message)` for expected failures. Preserve HTTP status and binary or streamed success responses. Check the result before dismissing the UI. Report unexpected failures with `captureError` and allowlisted metadata. Logs must exclude SQL, input, provider responses, signed URLs and credentials.

Session and settings reads use React’s request-scoped cache. Each render gets its own results. Never keep an account ID or settings object in a process-wide cache. List queries select the fields their views use. The Calendar picker reads names and rooms separately from its bounded agenda. Long notes and species profiles stay on detail and export paths.

## Journal and navigation

The root layout loads local WOFF2 files for DM Sans and Fraunces. Browser components import task names and bounds from `lib/intervals.ts`. Only type imports may cross into the client from `db/schema.ts`, so Drizzle stays on the server. `app/globals.css` defines theme and motion tokens. `app/journal.css` sets the responsive layout for the header, bottom navigation, care rows, dialogs and settings. The still life is decorative. User photos always use the authenticated image route.

The `@modal` slot opens Add and Edit over the current page on client navigation. Direct URLs render standalone forms. Saving an edit returns to a validated plant tab in the same server response as revalidation. `PlantTabs` keeps the other panels mounted while the URL changes so unsent notes survive tab switches. `PlantFinder` loads an owner-scoped index when opened and filters it in memory.

## Plants, care and dates

`lib/plant-write.ts` validates the draft, resolves species, stages optional images and writes owned records together. Retrying the same creation request reuses its identity. A known species can supply an existing care profile without another model call. Initial schedules and dates use the clamped interval and actual owner.

`lib/care.ts` handles recurring completion, skip, snooze and Undo. It computes weather-dependent dates before taking transaction locks. A write verifies the plant, schedule and revision, then changes the schedule and records its history atomically. A PostgreSQL trigger rotates the revision on update. Undo checks the originating schedule and applied revision and restores the precise prior timestamps. Timeline deletion removes history only. Notification snooze uses the same ownership and revision rules. One-offs use `lib/actions/tasks.ts` with their own IDs and completion markers.

`lib/schedule.ts` combines open one-offs and enabled recurring work for active plants. `lib/calendar.ts` validates URL selections. `lib/garden-time.ts` formats instants in the server’s configured time zone. Calendar arithmetic advances civil dates across daylight-saving changes. Today uses the end of the current day for display. Notifications use the current instant for due checks. Garden summaries use the earliest open task per plant.

Setup and Profile share `components/CityPicker.tsx`. A city name without coordinates is a valid label and leaves weather off. The city and model dropdowns use cancellable, same-origin POST requests to `/api/location` and `/api/providers/models`. Both validate the session and limit input size in `lib/lookup-request.ts`. The browser keeps the typed text separate from the selection and discards late responses.

## AI and provider scope

`lib/ai/availability.ts` gates AI actions before model-specific image preparation. An explicit opt-out blocks both interactive and scheduled work. The public provider catalog in `lib/ai/catalog.ts` supplies UI presets and approved key-page links. The provider editor validates the endpoint, model and key in `lib/provider-input.ts`. Changing the destination of a stored credential requires a new key. `lib/ai/crypto.ts` encrypts stored keys. Browser views receive only masked details.

`lib/ai/callSites.ts` resolves personal routing, shared defaults and eligible fallback credentials. Only the current account and the operator pool are eligible. An explicit route model takes priority. Otherwise identification, diagnosis, light estimates and requests with attached photos use the credential’s vision model when set. Text requests use the default. The old shared first route that copied the text default is treated as inherited, including when editing its order. The owner is explicit in background work. `lib/ai/providers.ts` constructs SDK clients, checks provider destinations and binds credentials to the configured host. Local Ollama is the intentional private-network exception. Streaming fallback can switch providers until the first output is sent. An interrupted reply stays incomplete.

The chat route streams plain text by default. Sprig requests `application/x-ndjson` so it can distinguish a complete reply from a dropped connection. Only the final completion record enables schedule review.

`lib/ai/schemas.ts` validates structured responses. `lib/ai/audit.ts` records request-specific outcome metadata for that owner. `lib/optimization.ts` signs time-limited schedule previews, verifies selected changes against current revisions, and returns reversal information. Weekly automation requires a separate opt-in. A suggested diagnosis or calculated care score remains an estimate.

## Media and recovery

`lib/photo-write.ts` stages a photo, checks ownership and commits the new cover, optional plant edits and upload receipt together. It cleans up staged bytes when a transaction fails. `lib/images.ts` creates WebP variants and a blurhash. Garden, Today and album tiles request thumbnails. The detail portrait requests the card, and enlarging a photo requests the full image. Removal waits for all three cleanup attempts and reports incomplete cleanup separately from a failed database change. The local and S3 drivers implement `lib/storage/index.ts`. The image route checks the plant and photo owner and sends private bytes with `Cache-Control: private, no-store`.

`lib/backup.ts` builds and validates one garden at a time. Export checks the complete archive. Import validates each section and reference, limits expanded bytes and decodes the expected image set. The preview binds confirmation to the file and account. Restore writes and verifies fresh image keys before a serializable database replacement. Existing species resolve by canonical name. Old files are cleaned only after commit. Ambiguous outcomes preserve staged bytes for investigation. See [backup scope and recovery](docs/operations.md#garden-zip-format).

## Startup and reminders

`instrumentation.ts` loads `lib/startup.ts` only in the Node runtime. Startup checks configuration, applies forward migrations, seeds optional operator defaults and starts the selected scheduler. A PostgreSQL advisory lock coordinates the CLI and simultaneous application starts before Drizzle reads the journal. Migration failures abort startup. Shared defaults use a separate transaction lock. `db/schema.ts` and `db/auth-schema.ts` define the data model. `db/migrations/` contains the forward history and snapshots. The upgrade fixture tests a real `0009` database and conflicting owner records.

`lib/scheduler.ts` runs a 15-minute check for each owner. `node-cron` suits one process. `lib/jobs.ts` uses `pg-boss` to coordinate workers. `lib/notify.ts` delivers through `lib/push.ts` and optionally single-user `lib/ntfy.ts`. Successful deliveries create deduplication markers. `lib/authGuard.ts` signs expiring notification actions without exposing the cron secret.

## Where to look next

| Directory | Responsibility |
| --- | --- |
| `app/` | Server-rendered routes, loading and recovery states, HTTP contracts and manifest |
| `components/` | Client interactions, feature views and shared `ui/` primitives |
| `lib/actions/` | User-facing writes, permission checks and cache revalidation |
| `lib/ai/`, `lib/storage/` | Provider adapters, validation, audit and image storage |
| `db/` | PostgreSQL schema, migrations and snapshots |
| `scripts/` | Setup, migration, icons, isolated browser and Compose checks. Only the legacy importer uses SQLite, through Node 24’s built-in read-only connection. |
| `test/`, `e2e/` | Vitest units, PostgreSQL integrations and production Playwright flows |
| `docs/` | [Operations](docs/operations.md) and [interaction checks](docs/interaction-checks.md) |
