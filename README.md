# 🌱 Sprig

[![License: MIT](https://img.shields.io/badge/License-MIT-2e7d32.svg)](LICENSE)

Sprig is a self-hosted plant journal. Keep photos and notes together, plan care on a calendar and check off the day’s tasks from your phone or computer. **No cloud account or AI key is required.**

[Quickstart](#start-a-new-garden) · [Screenshots](#screenshots) · [Backups](#save-and-restore-a-garden) · [Upgrades](docs/operations.md#upgrades-and-rollback) · [Contributing](CONTRIBUTING.md)

![Today shows four plants due for care, one completed task and a preview of the coming week.](docs/screenshots/today.jpg)

## Start a new garden

> **Single-user mode has no login.** Anyone who can reach Sprig can view, edit, export or replace the garden. Setup binds to this computer only. Keep single-user installations on a trusted private network. For shared access, [configure accounts and HTTPS](docs/operations.md#accounts-and-network-access) before adding data.

Use Git, Docker with Compose and Buildx, a POSIX shell and OpenSSL. Start Docker and make sure port 3010 is free. **Already have a garden?** Follow [Upgrades and rollback](docs/operations.md#upgrades-and-rollback) to keep your keys and volumes.

```sh
git clone https://github.com/hritikchaudhary/sprig.git
cd sprig
sh scripts/setup.sh
```

The first build downloads dependencies and can take several minutes. Setup creates private keys in `.env`, creates two new Docker volumes and starts Sprig and PostgreSQL 17. It waits for both services to become healthy. Keep a private backup of `.env`, including the volume names.

Open **[localhost:3010](http://localhost:3010)** on this computer. To check the services, run `docker compose ps`. Use `docker compose stop` and `docker compose start` to pause and resume. If a build stops, [retry with the same configuration](docs/operations.md#installation-and-recovery).

### Log your first task

1. Open [Sprig on this machine](http://localhost:3010). Choose **Skip location** before typing to stay local. Typing requests suggestions from Open-Meteo. You can keep the name without weather or choose a suggested city for forecasts. Edit or remove the suggested rooms, choose your experience, then select **Continue without AI**.
2. Choose **I’ll do this later** to open Today. Choose **Add your first plant**. Enter a **Plant name** such as Olive. A species, room and photo are optional.
3. Keep **Add a watering reminder** checked, select today’s date, set **Every (days)** to `7` and choose **Add plant**. To start without a reminder, clear the checkbox. You can create one later on the plant’s **Care** tab.
4. On **Overview**, enter a one-off task such as “Check roots” and press Enter. Open **Today**. Select the task’s checkmark, then **Undo** to bring it back. For recurring work, the adjacent menu lets you skip or snooze. After a message disappears, expand the day’s activity for Undo, or use the plant’s **Timeline**. Only the latest change to an unchanged schedule is reversible. Deleting history leaves its schedule alone.
5. Open **Calendar** to see one-offs, the next occurrence of each active schedule and recorded care. Choose **Add task** for a one-off, or check **Repeat this task** for a schedule. Use the arrow keys, Home, End, Page Up and Page Down to move between dates. Press Enter or Space to select.

Use **Search plants** in the header or press **Ctrl+K** or **⌘K** to find a plant by name, species or room. On smaller screens **Wishlist** is in Garden. **Settings** lets you set a greeting name, change your first day of the week or manage rooms. Select **System** in **Profile & location** to follow your device theme.

The garden uses the server’s `TZ` (UTC by default) for calendar days and reminders, even when you travel. Today includes work due later today. Recurring reminders wait for the due time. Calendar shows upcoming work, without projecting hypothetical repeat dates.

### Save and restore a garden

Use **Settings → Data & backup → Export garden ZIP** and store the ZIP privately. To restore, choose the ZIP and check the destination garden, counts, missing sections and AI settings. **Cancel** leaves the garden untouched. **Export first** saves a recovery copy. Only **Replace garden** commits the replacement. Read any warning and compare the plants, tasks and photos before reloading.

A ZIP covers one garden. For accounts, encrypted provider keys and server recovery, also [back up PostgreSQL, images and configuration together](docs/operations.md#back-up-the-installation). Test recovery on a separate installation.

## Screenshots

These screens show a fictional garden on a running Sprig installation. Open any image for the full view.

| Garden in dark mode | Plant overview | Recurring care |
| --- | --- | --- |
| [![Garden with room filters and plant photos](docs/screenshots/garden-mobile.jpg)](docs/screenshots/garden-mobile.jpg) | [![Monstera with a photo, location and upcoming care](docs/screenshots/plant-overview.jpg)](docs/screenshots/plant-overview.jpg) | [![Care schedules with task and interval fields](docs/screenshots/care-profile.jpg)](docs/screenshots/care-profile.jpg) |

<details>
<summary>Desktop Garden and Calendar</summary>

![Search, filter and browse nine plants grouped by room.](docs/screenshots/garden.jpg)

![December calendar beside the day's agenda and recent activity.](docs/screenshots/calendar.jpg)

</details>

<details>
<summary>Mobile care, calendar and journal</summary>

| Today | Calendar | Timeline |
| --- | --- | --- |
| ![Daily care queue](docs/screenshots/today-mobile.jpg) | ![Month and selected date](docs/screenshots/calendar-mobile.jpg) | ![Watering history and journal notes](docs/screenshots/timeline.jpg) |

</details>

<details>
<summary>Optional AI tools</summary>

These examples use a local simulated provider. Schedule changes require confirmation.

| Ask Sprig | Review suggested intervals |
| --- | --- |
| ![A question about damp soil and a sample reply](docs/screenshots/ai-chat.jpg) | ![A preview showing changes to watering and misting](docs/screenshots/ai-tuneup.jpg) |

</details>

## Optional services and privacy

- **Weather** uses Open-Meteo. Suggestions send your search text as you type. Choosing a match enables weather requests using its coordinates. Keeping just the name turns weather off. Skip location before typing to avoid both lookups.
- **AI** is optional. Configure local Ollama, Ollama Cloud, OpenAI, Anthropic, Google or an OpenAI-compatible endpoint in **Settings → AI providers**. Use **Get API key** for the provider’s key page. Choose a default, select **Load models** to request the provider’s current list, or **Type manually** to enter a model ID. Enabled tools can share plant information, notes, chat and images with the selected provider and its fallbacks. A provider may charge for requests. Manual care works when the tools are off. Review suggestions before acting. A care estimate or a photo suggestion cannot establish a diagnosis or guarantee pet safety.
- **Photos** stay in the local data volume by default. Optional S3-compatible storage sends image files to the bucket you configure. Choose JPEG, PNG, WebP or AVIF up to 10 MiB.
- **Reminders** use optional Web Push or a single-user ntfy topic. Delivery can expose notification text and action links to the device or service. Use a private topic and turn off reminders on shared devices.
- **Installation and offline use** depend on browser support and a secure context. Use the browser’s install or Add to Home Screen control. The service worker caches public icons and provides an offline explanation. Reconnect to view private data or retry a change. Sprig has no offline write queue.

See the [configuration matrix, network setup, backup formats and troubleshooting](docs/operations.md).

## Development

Sprig uses Node 24, Next.js 16 App Router, React 19, strict TypeScript, Tailwind, Radix, Vaul and Drizzle with PostgreSQL. [Contributing](CONTRIBUTING.md) covers a clean development checkout, separate test databases, Vitest, Playwright, accessibility checks and the Docker smoke test.

Read the [architecture map](ARCHITECTURE.md), [interaction checklist](docs/interaction-checks.md), [changelog](CHANGELOG.md) and [code of conduct](CODE_OF_CONDUCT.md). [Report security issues privately](SECURITY.md#reporting-a-vulnerability).

## License

Copyright © 2026 Hritik Chaudhary. Sprig’s code is available under the [MIT License](LICENSE). Forks can point the **Source code** link in Settings at their repository with `NEXT_PUBLIC_SOURCE_URL` before building.

The potted-plant artwork by Twitter and other contributors comes from [Twemoji](https://github.com/twitter/twemoji/blob/v14.0.2/assets/svg/1fab4.svg) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The app icons scale and center it on a rounded background. See [third-party notices](THIRD_PARTY_NOTICES.md) for the derived files and other licenses.
