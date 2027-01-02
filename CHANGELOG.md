# Changelog

Sprig follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html). During the 0.x series a minor release may include breaking changes.

## [Unreleased]

### Added

- A single command for new local installations, with fresh secrets and dedicated PostgreSQL and photo volumes.
- Desktop and mobile screenshots from a sample garden in the [README](README.md#screenshots).
- A garden journal with local typefaces, a botanical mark, a Today illustration, a compact desktop header and mobile navigation. Find a plant with Ctrl+K or ⌘K.
- Today’s activity keeps Undo available after reload. Calendar and plant pages can plan one-off or recurring tasks. Add a plant with its first watering date and review a wish before bringing it into the garden.
- Settings includes display name, theme, week start, AI tools and room shortcuts. In multi-user gardens, **Sign out** appears beside your account at the top of Settings.
- Manual onboarding and care with skippable location and optional AI. New plants can reuse an existing species profile.
- Selectable city suggestions in setup and Profile, with a manual name option when weather is unavailable.
- Model dropdowns and direct key links in setup and AI provider settings.
- One-off tasks on Today, Calendar and plant detail. Recurring care has dated snooze options, history and revision-checked Undo.
- A garden ZIP review step with counts, explicit confirmation, verified image staging, wishlist and legacy archive handling.
- Linkable plant tabs, in-memory chat drafts, reviewed schedule proposals, plant assignments and per-account AI activity.
- A private configuration helper, PostgreSQL upgrade fixtures, production Chromium and WebKit checks, axe accessibility checks and an isolated Compose recovery test.

### Changed

- The legacy SQLite importer uses Node 24’s built-in reader. Contributors no longer need a separate native SQLite build. Sprig still runs on PostgreSQL.
- Today, Garden and Calendar read smaller records. Calendar fetches only work in view and includes overdue care when the grid spans today.
- The browser loads local WOFF2 fonts and no longer downloads the database schema for the task picker.
- The Compose host port defaults to loopback on 3010. Single-user mode still has no login. Use a trusted network. Keep the existing `plants_db` and `plants_data` volume names on upgrades.
- The browser, Better Auth and public app origin must match. Multi-user installations need a separate random session secret. Blank single-user secrets use the installation encryption key.
- Weather, calendar dates, reminders and optional weekly schedule changes use the installation’s time zone. Weekly optimization is opt-in.
- Sprig’s code and package metadata use [MIT](LICENSE). App icons retain their [Twemoji attribution and terms](THIRD_PARTY_NOTICES.md).

### Fixed

- The Ollama Cloud preset uses the hosted API model name. Saved model IDs stay unchanged.
- Photo identification shows the selected model and a safe failure reason in AI activity. Retry keeps the photo and draft. Ollama’s photo picker filters out known text-only models.
- The task picker and interval input now align in the schedule editor, including in WebKit.
- Edit keeps the selected tab even if you open it immediately after switching tabs. A retry after a lost response reuses the uploaded photo. If a draft changed, Add and Edit keep it open and explain how to check the previous save.
- Sign-in and registration wait for their handlers to load. The browser can no longer submit credentials in a URL while scripts are loading.
- Signing out with multiple tabs open keeps the warning visible if Sprig cannot confirm that push notifications were removed.
- Reopening Search or a confirmation immediately after dismissing it keeps focus in the new dialog.
- Profile keeps a city available for retry after a failed save. A delayed response preserves newer typing.
- Stale Undo, notification snooze, duplicate taps and historical deletion can no longer overwrite newer schedule changes. Plant creation and note retries preserve operation identity.
- Concurrent starts coordinate migrations and shared provider setup. Settings creation is atomic. Plant, photo, schedule, organization, provider, audit and backup operations check account ownership.
- A restore stops if garden records change during review or image staging. The review explains whether a saved location will be used for weather.
- Disabled AI stops provider work. Pet safety handles negated and mixed claims conservatively. Missing weather readings no longer predict frost.
- Shared-device recovery, interrupted uploads, delayed requests, keyboard navigation, reduced motion, contrast and small-screen controls have regression coverage.

### Security

- Updated Sharp and its image codecs, runtime dependencies and build tools to address published vulnerabilities. Rebuild the application image to pick up the fixes.

### Upgrade notes

Back up the database, media and configuration before upgrading. Migration `0010` records conflicting settings in `settings_recovery_0010`, repairs only provable schedule ownership and adds revision checks. It also adds a settings ID default, retry IDs for plant creation and photo uploads, and a Dust reminder preference. Inspect any ownership warnings locally. Follow the [upgrade and rollback procedure](docs/operations.md#upgrades-and-rollback).

[Unreleased]: https://github.com/hritikchaudhary/sprig/commits/main
