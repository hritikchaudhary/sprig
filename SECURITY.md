# Security Policy

Sprig is a self-hosted garden journal with optional AI, notification and storage providers. See the [operator guide](docs/operations.md) for setup, privacy and recovery.

## Supported versions

Sprig is pre-1.0. Security fixes are applied to the latest `main` and the most recent tagged release. Please always run the latest version.

## How credentials are protected

- Provider API keys (OpenAI, Anthropic, Google, OpenAI-compatible, Ollama, etc.) are **encrypted at rest** using AES-256-GCM (`lib/ai/crypto.ts`). The encryption key is supplied via the `APP_ENCRYPTION_KEY` environment variable and is **never** stored in the database.
- Model calls, connection tests and model discovery decrypt stored keys in server memory. AI activity is scoped to the requesting account. It records the feature, provider, model, timing, available usage counts and a predefined outcome. Sprig omits raw provider errors, keys, prompts and photos from these entries. Legacy unowned entries stay unassigned.
- The cron tick checks `x-shared-secret`. Notification snooze checks a signed, expiring action bound to its owner, plant and schedule revision. Both depend on `PLANTS_SHARED_SECRET`. Protect notification content and links.

Sprig runs in one of two modes (`AUTH_MODE`):

- **`single` (the default)** — no accounts, no login; the app opens straight to the one implicit owner's garden. **Keep the entire app on a trusted network.** Anyone with access can export or replace the garden.
- **`multi`** — real accounts (email/password, plus optional GitHub/Google OAuth via Better Auth) with per-user isolation of plant data (plants, notes, schedules, rooms, care log, photos). Use a separate strong `BETTER_AUTH_SECRET` and HTTPS. Registration is open to people who can reach the site. Set up the operator account before allowing access and use an upstream access policy for private groups.

## Provider credential isolation (multi-user mode)

AI provider credentials are scoped per account:

- Each account's credentials are private to it — another account cannot list, edit, delete, test, or use them. The AI routing layer only ever resolves credentials the calling user owns (or the shared pool below), so one tenant's keys are never used to bill another tenant's AI calls.
- An optional **shared operator pool** (credentials with no owner, e.g. one seeded from `OLLAMA_API_KEY` at boot) is usable by every account as a default, but is managed only by the **install owner** (the first/oldest account, treated as admin) — regular accounts cannot edit or delete it.
- Existing API keys never return to the browser. Only the masked hint is shown. A newly entered key travels from the form to the server, so protect the transport.

Local Ollama can reach private network addresses by design. Restrict server egress to trusted destinations and only give account access to people you trust. Configured fallbacks may receive the same request, including photos and notes. Check service permissions and costs before sharing a credential.

## Data and backups

- The application checks ownership on images and export. Backups contain private data, such as photos, notes and location. Garden ZIPs exclude credentials, account sessions, subscriptions and audit records. Full database backups also contain authentication records and encrypted provider secrets. Protect both backups and the original configuration.
- Browser storage can retain non-secret setup progress during onboarding in that tab. Account changes clear it. The service worker caches public icons. Revoke notification permission if sign-out cannot remove a device subscription.
- Health checks are public. Restrict process metrics at the network boundary or set `PLANTS_METRICS_SECRET`. Keep PostgreSQL, database tools and raw storage private.

## Reporting a vulnerability

**Please do not open a public GitHub issue for security problems.** Responsible disclosure protects other self-hosters who have not yet updated.

Use [GitHub private reporting](https://github.com/hritikchaudhary/sprig/security/advisories/new) from the repository’s **Security** tab. Include only redacted evidence and synthetic data.

Please include:

- A description of the issue and its impact (e.g. credential disclosure, RCE, auth bypass).
- Step-by-step reproduction or a proof of concept.
- Affected version / commit and your deployment method (Docker, bare Node, etc.).

### What to expect

- **Acknowledgement** within 3 business days.
- An initial assessment and severity triage within 7 business days.
- We will keep you updated on remediation progress and coordinate a disclosure timeline with you. With your consent we are happy to credit you in the release notes.

Please give us a reasonable opportunity to ship a fix before any public disclosure.

## Scope

In scope: the Sprig application code in this repository, its Docker image, and its handling of secrets and AI provider credentials.

Out of scope: vulnerabilities in third-party AI providers, the underlying OS/runtime, or misconfiguration of a self-hosted deployment (e.g. exposing the app publicly without auth, leaking your own `.env`).
