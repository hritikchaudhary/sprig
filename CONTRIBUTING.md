# Contributing to Sprig

Bug reports, documentation, tests and code are welcome. Please follow the [Code of Conduct](CODE_OF_CONDUCT.md). Sprig uses the [MIT License](LICENSE). Contributions are offered under the same terms. Keep the attribution for [third-party artwork](THIRD_PARTY_NOTICES.md).

## Set up a clean checkout

Use **Node 24**, npm, PostgreSQL 17 and a POSIX shell. Docker is convenient for an isolated database and required for the Compose smoke test. The [README](README.md) covers the separate self-hosted installation.

```sh
git clone https://github.com/hritikchaudhary/sprig.git
cd sprig
npm ci --no-audit --no-fund
```

Read [AGENTS.md](AGENTS.md) and the [architecture map](ARCHITECTURE.md). Before changing framework code, check the relevant **Next.js 16** guide under `node_modules/next/dist/docs/`. In particular check route handlers, server actions, App Router navigation, configuration and instrumentation against the installed version.

### Disposable development and test databases

Use a new shell in the clean checkout. Keep production credentials and gardens out of this shell. The example starts a fresh PostgreSQL server on a random loopback port with an in-memory data directory. It needs no existing volumes. **Stopping it discards the development and test data.** Run the commands in the same shell and stop if one fails.

```sh
export POSTGRES_PASSWORD="$(openssl rand -hex 24)"
db=$(docker run --rm -d --tmpfs /var/lib/postgresql/data \
  -p 127.0.0.1::5432 -e POSTGRES_USER=sprig -e POSTGRES_PASSWORD \
  -e POSTGRES_DB=sprig_test postgres:17-alpine)
docker exec "$db" pg_isready -h 127.0.0.1 -U sprig -d sprig_test
```

Repeat the readiness check until it reports **accepting connections**. Verify that `docker port "$db" 5432/tcp` lists just a loopback address. Then create the separate development database.

```sh
docker exec "$db" createdb -U sprig sprig_dev
port=$(docker port "$db" 5432/tcp | cut -d: -f2)
export DATABASE_URL="postgres://sprig:$POSTGRES_PASSWORD@127.0.0.1:$port/sprig_dev"
export TEST_DATABASE_URL="postgres://sprig:$POSTGRES_PASSWORD@127.0.0.1:$port/sprig_test"
export DATA_DIR="$(mktemp -d)"
export APP_ENCRYPTION_KEY="$(openssl rand -base64 32)"
export PLANTS_SHARED_SECRET="$(openssl rand -hex 32)"
export AUTH_MODE=single BETTER_AUTH_SECRET='' BETTER_AUTH_URL='' TZ=UTC
export NEXT_PUBLIC_APP_ORIGIN=http://localhost:3000 NEXT_TELEMETRY_DISABLED=1
npm run db:migrate
npm run dev -- --hostname 127.0.0.1
```

Open [localhost on port 3000](http://localhost:3000), choose Skip location and Continue without AI. Stop the dev server before building. If using your own **disposable** local PostgreSQL, create two distinct databases, give the test role permission to create temporary databases and set the same variables. The Compose hostname `db` is internal to that network.

## Reproduce the release checks

Use the disposable shell above. Browser tests run the production build on `127.0.0.1:3409`, so build with that origin. Installing dependencies, browser binaries and Docker images requires downloads. The tests use synthetic data and local fixtures for services.

```sh
export NEXT_PUBLIC_APP_ORIGIN=http://127.0.0.1:3409
export CI=true
npm run typecheck
npm run lint
npm test
npm run build
npx playwright install chromium webkit
npm run test:browser
npm run test:compose
```

- `npm run typecheck` generates Next.js route and static image declarations before running TypeScript. A clean checkout does not need a prior development server or build. Keep `next-env.d.ts` and `.next/` out of Git.
- `npm test` uses Vitest. Without `TEST_DATABASE_URL`, a local run outside CI runs unit checks and reports the skipped database suites. That is a partial check. CI rejects a missing database or skipped tests.
- The test URL must use PostgreSQL on loopback with database `sprig_test` or `sprig_test_<suffix>`, without query parameters, distinct from the app database. Check both destinations and `DATA_DIR` before running migrations or tests. The suites write real rows. They never use `DATABASE_URL` as a substitute for a missing test URL.
- The upgrade test migrates a new database through `0009`, inserts conflicting synthetic records and runs the remaining migrations. Playwright creates a separate randomly named database and image directory for each account mode and engine. The runner checks browser bundles for server-only values and accidental Drizzle imports. It also verifies that an invalid multi-user configuration exits before migrations and drops only the databases it created. Port 3409 must be free.
- For a focused run, use `npm test -- test/integration/care.test.ts` or `SPRIG_BROWSER_MODE=single npm run test:browser -- --project chromium --grep 'ten due plants'`. Rebuild after changing app code. Before running the browser cases, the harness rejects an invalid multi-user configuration and starts two production servers against the same fresh database. Both must open the garden with one owner, one settings row and one set of shared provider defaults. Browser checks use a local provider stub, offline weather and geocoding fixtures, synthetic photos, fake permissions and simulated push responses. The [interaction checklist](docs/interaction-checks.md) describes the remaining manual checks.
- Optionally set `SPRIG_EVIDENCE_DIR` to an existing private directory outside the checkout. Playwright will save synthetic screenshots and ten-task lab timing summaries there. No evidence directory is required in CI. Never capture real keys, account details or private images.
- `npm run test:compose` requires a local Docker Unix socket, Compose, Buildx, OpenSSL and Chromium. It generates configuration in a private temporary directory and verifies names and mounts before using new labeled volumes. It checks a production build, startup, manual setup, a photo, ZIP bytes, restart and recovery using fresh volumes. It removes its own resources.
- `npm test -- test/lib/fresh-setup.test.ts` tests the installer against a simulated Docker CLI in temporary checkouts. For a real first-time walkthrough use [the quickstart](README.md#start-a-new-garden) from a separate fresh checkout with an isolated local Docker engine and port 3010 free. Keep the contributor database variables out of that shell.
- [CI](.github/workflows/ci.yml) runs these checks on pull requests and changes to `main` using Node 24 and a PostgreSQL 17 service. No live provider credentials are required.

When finished, stop the disposable database with `docker stop "$db"`. Remove only the temporary image directory you created and close the disposable shell. If returning to development in that shell, unset `CI` and restore the port 3000 app origin.

## Make a change

For a new feature or broad refactor, discuss the problem in an issue before writing code. Small fixes and documentation improvements can go straight to a pull request.

AI assistance is welcome. Explain any substantial use in the PR, review every line and be ready to maintain it. Include a reproducible example or test, the checks you ran and any gaps. Keep private garden data, credentials and provider logs out of prompts and public reports.

1. Work on a topic branch from `main`. Keep the diff focused and add a regression that demonstrates the problem.
2. Keep TypeScript strict. Use `ok(data)` or `err(message)` from [lib/result.ts](lib/result.ts) for expected errors. Check `result.ok` before clearing drafts, dismissing dialogs or showing success. Use safe HTTP statuses for routes and `captureError` with sanitized metadata for unexpected failures.
3. Resolve the owner on the server and verify parent and child ownership before writes, storage or provider calls. Never log credentials, signed links, queries, inputs or provider response bodies.
4. Generate forward migrations with `npm run db:generate -- --name descriptive_name`, inspect the SQL and snapshots, and test fresh installation and upgrade. Keep historical migrations unchanged.
5. Check keyboard, touch, focus return, small screens, reduced motion, retry and cancellation. Update docs or [`.env.example`](.env.example) with changed behavior. Run the release checks and fill out the [pull request template](.github/pull_request_template.md).

Use the [bug](.github/ISSUE_TEMPLATE/bug_report.yml) or [feature](.github/ISSUE_TEMPLATE/feature_request.yml) template for public feedback. Include only synthetic reproduction data. Send security reports through the [private reporting process](SECURITY.md#reporting-a-vulnerability).
