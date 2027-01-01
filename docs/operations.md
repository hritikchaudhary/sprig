# Running Sprig

For a new Compose installation, start with the [README](../README.md#start-a-new-garden). This guide covers configuration, privacy and recovery. Treat the database, image volume, configuration and ZIP files as private.

## Accounts and network access

**Single-user mode has no login.** Anyone with network access to the app can act as the owner. Keep the default loopback binding or protect the whole site behind a trusted private network. A URL known only to you does not restrict access.

For a new installation with accounts, set `AUTH_MODE=multi` and a separate `BETTER_AUTH_SECRET` generated with `openssl rand -base64 32`. Keep it distinct from `APP_ENCRYPTION_KEY`. Use HTTPS at the browser-facing origin. Put the reverse proxy on the same host or a private network, preserve the host and scheme, allow streaming responses and set body limits to cover the upload sizes below. Keep PostgreSQL private.

Create the operator account first, before allowing other visitors. Email/password registration is available to anyone who can reach the site. The oldest account can manage shared AI credentials. Restrict access upstream if you want a closed group. Each gardener has private plants, settings, photos, history, provider credentials and an AI activity log. Species profiles are shared by canonical name. Sign out before sharing a device. If push removal cannot be confirmed, revoke notification permission in the browser.

Choose the account mode before creating data. Single-user startup refuses a database with registered logins, multiple owners or an unrecognized owner. If this happens, restore the original mode and database configuration. Keep the account rows intact. Switching modes does not assign the implicit owner’s existing records to a new login. For a transition, take a full backup, start a separate multi-user installation, create the intended account and review a garden ZIP there. Keep the source installation until you have verified recovery. Never start a multi-user database in single-user mode.

## Installation and recovery

For a new garden, `sh scripts/setup.sh` checks Docker, Buildx and Compose, then uses [the configuration helper](../scripts/setup-env.sh) to generate local secrets. It selects unique names for this Compose project, its image, containers and external volumes. It refuses existing configuration, extra Compose files, inherited Compose or database overrides and remote Docker hosts. Use a clean shell in the checkout. No host installation of Node or PostgreSQL is required.

- **Before setup writes `.env`**, resolve the reported issue and run `sh scripts/setup.sh` again.
- **If the build or startup failed after setup wrote `.env`**, keep the file and both volumes. Check `docker compose ps`, available disk space and Docker’s logs locally. After correcting the problem, run `docker compose up -d --build --wait`. If port 3010 is occupied, update both `SPRIG_PORT` and `NEXT_PUBLIC_APP_ORIGIN` in `.env` first.
- **To verify the default install**, run `curl -fsS http://localhost:3010/api/health` and `curl -fsS http://localhost:3010/api/auth/get-session`. Expect a healthy result and a null session in single-user mode. Open [Sprig](http://localhost:3010) and confirm you can reach setup.
- **To configure a fresh installation manually**, run `sh scripts/setup-env.sh` by itself and edit `.env` before the first build. Set unique project, image, container and volume names as described below. Create the two external volumes explicitly with `docker volume create` after verifying the names are unused. Then run `docker compose up -d --build --wait`.

## Configuration

Start from [`.env.example`](../.env.example). Keep the file private and outside Git. Recreate containers after runtime configuration changes. Rebuild the app after changing a public build variable. Only public values belong in `NEXT_PUBLIC_*`.

| Setting | Effect |
| --- | --- |
| `SPRIG_BIND`, `SPRIG_PORT` | Compose defaults to `127.0.0.1:3010`. Node listens on 3000 inside the container. A dev server started on the host normally uses port 3000. |
| `NEXT_PUBLIC_APP_ORIGIN` | Set the exact browser origin, including scheme and nonstandard port, with no path or trailing slash. Compose builds and runs with this value. The default is `http://localhost:3010`. Use `http://localhost:3000` for local development. Rebuild after a change. |
| `BETTER_AUTH_URL` | Blank inherits the app origin. If provided it must match. Use the same hostname in the browser, proxy, OAuth callback and configuration. |
| `AUTH_MODE`, `BETTER_AUTH_SECRET` | `single` allows a blank secret and falls back to the encryption key. `multi` requires a separate random secret of at least 32 characters. |
| `APP_ENCRYPTION_KEY` | Required. Base64-encoded 32 random bytes. Keep the original with the backups. Replacing it makes existing encrypted provider keys unreadable. |
| `PLANTS_SHARED_SECRET` | Use a long random signing secret for external cron requests and expiring reminder actions. Rotation invalidates existing action links. Never share it with clients. |
| `DATABASE_URL` | PostgreSQL connection string. Inside Compose the bundled hostname is `db`. A host process needs a host-accessible database. The bundled database has no published port. |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Initialize the bundled database on an empty volume. Match `DATABASE_URL`. Editing these variables alone cannot rotate an existing database password. |
| `DATA_DIR`, `STORAGE_DRIVER` | Default `local` stores image variants in `DATA_DIR/images`. Compose sets `DATA_DIR=/data` and uses the external image volume selected by `SPRIG_DATA_VOLUME`. For host development the default is `./data`. |
| `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION` | Required bucket and credentials for `STORAGE_DRIVER=s3`. Set the actual region for AWS or `auto` for R2. Grant access only to this app’s private bucket, including list, read, write and delete. |
| `S3_ENDPOINT`, `S3_FORCE_PATH_STYLE` | Leave endpoint blank for AWS. Set the service URL for compatible storage and use `true` for path-style addressing when required. Changing drivers does not move existing files. |
| `TZ` | Use an IANA time zone, for example `UTC` or `America/New_York`. All accounts share the installation’s clock. Calendar days and week boundaries follow it. Set it before creating schedules. |
| `SCHEDULER` | `node-cron` runs a check every 15 minutes in one process. Use `pgboss` to coordinate workers with PostgreSQL when scaling. Avoid a second independent timer. |
| `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` | Optional multi-user sign-in. Set both values per provider. Register `/api/auth/callback/github` or `/api/auth/callback/google` on your origin. |
| `OLLAMA_API_KEY` | Optional operator-wide cloud credential. Startup seeds the pool if absent. Removing this variable does not erase a previously stored credential. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Optional Web Push pair and contact URI. Only the public key goes to the device. Keep the pair stable with the installation. |
| `NTFY_URL`, `NTFY_TOPIC` | Optional single-user notification service root and private topic. Both are required. |
| `NEXT_PUBLIC_SOURCE_URL` | Public repository link in Settings. Set it to your fork before building. |
| `PLANTS_METRICS_SECRET`, `LOG_LEVEL` | Set a secret for the `x-metrics-secret` header or restrict `/api/metrics` at the network boundary. A blank secret leaves process metrics public. Logging defaults to `info`. Keep the default Content Security Policy enabled. |

For a second local installation, use a clean checkout and choose a free port, matching origin, separate database and new image storage. Set `COMPOSE_PROJECT_NAME` and give `SPRIG_CONTAINER`, `SPRIG_DB_CONTAINER`, `SPRIG_IMAGE`, `SPRIG_DB_VOLUME` and `SPRIG_DATA_VOLUME` unique values. A different project name alone does not isolate these external names. Create both new volumes explicitly. If using an alternative environment path, set `SPRIG_ENV_FILE` to that path and also pass it to `docker compose --env-file`.

## Choose an AI provider

In setup, expand **Use my own AI provider**. You can also open **Settings → AI providers**, turn on AI and choose **Add**. The key link opens the provider’s own site. Local Ollama needs a reachable server and no key. For a custom OpenAI-compatible service, enter its base URL and use a key issued by that service. Sprig shows a direct link for recognized endpoints only.

Choose a preset or press **Load models** to fetch the provider’s list using the entered or saved key. This lookup does not generate content or save settings. **Test** sends a text request that the provider may bill. A successful reply confirms only the text connection.

For **Vision model**, choose **Same as default model** if your default accepts photos. Otherwise select a model that does. When Ollama supplies capabilities, Sprig hides known text-only choices from the photo list. Models without capability information can still appear, and either field accepts a typed ID. Check **Provider order by feature** for overrides and fallbacks.

If identification fails, open **AI activity** beside **Retry identification** to see the model used and any available failure reason. It opens in a new tab so the photo and draft stay in place. Fix the provider settings if needed, then retry with the same photo or finish manually.

## Data flows

- **Location**. After a short pause, city searches of two or more characters go to Open-Meteo for suggestions. Choose a match by touch or with the arrow keys and Enter. A confirmed match enables weather requests with its latitude and longitude. Keeping the typed name without weather clears both coordinates. Skip before typing to avoid city lookup too. Manual care continues if weather is unavailable. Without a location, completion uses the base interval. With a location, season and available humidity can adjust watering. Reminder delivery uses the due time. One-off dates are stored at noon on the selected garden day.
- **AI**. Choose **Continue without AI** or turn AI off in Settings to stop AI work. Without a usable provider, manual tools remain available. A shared provider may already exist on an installation. Individual keys and an ordered fallback chain can be configured in **Settings → AI providers**. A fallback can receive the same input and incur charges. Automatic care profiles and connection tests allow 15 seconds for generation. Other structured requests share a two-minute limit across providers. Chat allows three minutes and never switches provider after the reply starts. Reachable local Ollama URLs are resolved from the server or container. Only allow trusted users to configure them.
- **Requests**. Identification, photo checks and light estimates can send a selected image. Sprig prepares a JPEG copy for AI with metadata removed and a longest side of up to 1080 pixels. Creating a new species or wishlist item can request a shared profile. Chat and optimization can include notes, plant context, care and up to three recent images. Reviewing a chat suggestion can send the completed answer for extraction. Ordinary optimization offers a preview. Weekly auto-optimization is a separate opt-in that can change intervals unattended. Turn it off to require review. The audit page shows your own request metadata and outcomes. It does not store prompts or raw provider errors.
- **Storage**. Uploads produce thumbnail, card and full-size WebP derivatives. Browser image requests go through ownership checks and use private, no-store responses. Protect the disk or bucket itself. Protect the entire backup, including garden notes, locations and photos.
- **Reminders**. Generate a VAPID pair with `npx web-push generate-vapid-keys` from an installed checkout. Set a real contact URI such as a monitored `mailto:` address and restart. Use HTTPS or a supported localhost secure context. On the intended device open **Settings → Notifications**, opt in, grant permission and send a test. Each browser or installed app needs its own subscription. Platform support varies. For ntfy set the service root without the topic path and choose a private high-entropy topic, then subscribe on the device. Protect the topic and signed action links like secrets. Avoid sharing photos of notifications.
- **Timing**. Quiet hours include the start and exclude the end, including overnight. Equal start and end disable the quiet period. The scheduler checks daily and weekly reminders on its local tick. The weekly summary is scheduled for Sunday at 18:00. A digest in quiet hours can be suppressed. Switching the calendar’s first weekday changes the grid, not the weekly delivery day.
- **Offline**. Public icons can remain available. Reopen the app online to update the service worker. After an interrupted write check the current record and use the offered retry or Undo. Private pages and writes require a connection.

## Garden ZIP format

**Settings → Data & backup** exports one garden as a version 2 ZIP containing `plants.json` and `images/`. It includes rooms, referenced species, plants, all three variants per photo, notes, care schedules, history, one-offs, tags, collections, their links, settings and wishlist. It excludes accounts, sessions, provider credentials and routing, subscription endpoints, delivery records, audit logs and server secrets. It cannot recover keys or other accounts.

Restoring replaces the selected garden. Export it first. Check the target, counts, location, AI and auto-optimization choices before pressing **Replace garden**. Confirmation checks the ZIP, account and reviewed garden again. A newer edit, even during image staging, stops replacement. Use **Retry check** to review the same file against the latest garden. Validation checks file sizes and ZIP checksums and rejects duplicate entries, malformed records, incomplete sections, broken links and missing or unreadable image variants. A checksum detects accidental damage. Only restore files you trust. Older unversioned archives may omit wishlist. In that case the target wishlist is kept and the preview says so. Other missing required sections block restore. Keep the original file if validation fails.

The importer verifies staged image bytes before committing the database replacement. It assigns fresh record IDs and reconnects links, retaining timestamps. Existing species with the same canonical name keep the destination profile. Other accounts and the shared catalog remain intact. Restored history cannot undo changes from before the restore. Check any cleanup warning before discarding a recovery copy. A lost response leaves the outcome uncertain until you inspect the garden.

Limits are 100 MiB per ZIP, 160 MiB expanded, 5,000 archive entries, 12 MiB of JSON, 50,000 rows per section and 16 MiB per WebP image. Allow multipart overhead at the reverse proxy. Export also validates the archive. If a linked record has conflicting ownership, export and restore stop until the operator checks the original records. Use a full installation backup for larger gardens.

## Back up the installation

For bundled PostgreSQL and local images, pause all writers to keep the snapshots consistent. Run from the Compose checkout. The following creates a new private directory for each backup. Keep a secure, separate copy of the configuration and record the running code revision or image digest.

```sh
umask 077
backup=$(mktemp -d ../sprig-backup.XXXXXXXX)
cp .env "$backup/config.env"
git rev-parse HEAD > "$backup/revision"
docker compose stop plants
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --no-owner --no-privileges' > "$backup/garden.dump"
docker compose run --rm --no-deps -T --entrypoint tar plants -C /data -cf - images > "$backup/images.tar"
docker compose start plants
docker compose exec -T db pg_restore --list < "$backup/garden.dump" > /dev/null
tar -tf "$backup/images.tar" > /dev/null
```

Check every command’s exit status. If capture fails, restart the stopped app, retain the last good backup and investigate before upgrading. Use your database provider’s consistent backup mechanism for external PostgreSQL. For object storage, preserve a matching private bucket snapshot or versioned copy instead of the local image archive. Store backups encrypted and restrict access.

### Recover into fresh volumes

Use a separate checkout of the saved revision with a copy of the saved configuration. Set fresh names, a free loopback port and its matching origin as described above. Keep the original encryption key. Disable outbound delivery and isolate the network during rehearsal, since a full dump can include subscriptions and scheduled work. Verify the destination database, empty volumes and project before starting. Use a trusted archive from your own installation. Point `backup` to its directory.

```sh
docker compose build plants
docker compose up -d --wait db
docker compose exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-privileges --single-transaction' < "$backup/garden.dump"
docker compose run --rm --no-deps -T --entrypoint tar plants -C /data -xf - < "$backup/images.tar"
docker compose up -d --no-build --wait
```

Check the health and session endpoints at the new origin. Verify account access, counts, a care date, a photo at full size, and a ZIP export. Restart the app and repeat the checks. Never run a recovery rehearsal against the source volumes or a live bucket.

## Upgrades and rollback

Keep the existing `.env` and the exact project and volume names. Skip both setup scripts. Older installations that omit volume overrides still use `plants_db` and `plants_data`. For automatic setups the generated identifiers are in `.env`. Check `docker compose config --volumes` and the running containers’ mounts before starting an upgrade.

1. Record the current revision and configuration. Take and rehearse a full backup. Stop old writers before migrating. Read [Unreleased changes](../CHANGELOG.md#unreleased).
2. Use the selected release in a clean checkout. Compare `.env.example` with the saved configuration and keep the original secrets. Build with the intended public origin and source URL. Start one app instance to run migrations. On a host checkout with Node 24 and dependencies installed, `npm run db:migrate` applies the same history to `DATABASE_URL`.
3. Check health, login, photos, schedules and account preferences. Migration `0010` copies each conflicting settings group to `settings_recovery_0010`, ranks onboarded rows first, then latest update and ID, and retains an AI opt-out from any duplicate. A unique owner index prevents recurrence. The recovery table contains private data. Compare it locally before reconciling differences. Only schedules linked to a verified plant owner are repaired. Review any unresolved ownership warning with the source records. Never assign unknown rows to the first account.
4. The same migration versions schedule edits, supplies a settings ID default and deduplicates retries for plant creation per owner and photo uploads per owner and plant. Neither retry ID is exported. The new Dust reminder switch keeps the previous enabled default. Keep prior migrations and the recovery table. Newer schedules invalidate old Undo actions.
5. If verification fails, stop the candidate, preserve the failed state separately and restore the previous database, files and configuration into fresh storage with the previous application revision. Verify recovery before switching traffic. Reverting application files alone cannot reverse database changes. Keep subsequent writes separate for reconciliation.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Container unhealthy or startup stops | The production server exits on invalid authentication, storage configuration or migrations. Check Compose service status, database readiness, required S3 settings if selected, the 32-byte encryption key and access to the image mount. The app runs as UID/GID 1001. Inspect logs locally and redact secrets. |
| Health works but login fails | Check `/api/auth/get-session` separately, the account mode and the exact public origin. Rebuild after changing public variables. A 429 asks you to wait before trying again. |
| No provider, city or weather | Skip these steps. Verify DNS, provider access and provider settings only if you want them. A missing profile still allows manual schedules. |
| Push is unavailable | Check HTTPS, browser support, installed-app requirements, permission, VAPID settings, quiet hours, the server time zone and subscription status. Try the device test. |
| Upload or restore refused | Check file type, size, proxy limits, storage access, free space and the archive summary. Retain the current garden and the original ZIP. |
| Migration reports conflicting data | Preserve the dump and check the recovery table and owner relations locally. The application excludes records with unverified owners. |
