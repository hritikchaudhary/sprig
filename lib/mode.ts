/**
 * Deployment mode. `PLANTS_MODE=selfhost` (default) runs the lean
 * single-tenant / self-host product; `PLANTS_MODE=managed` enables the hosted
 * multi-tenant behaviours (e.g. the AI proxy, per-user-only notification
 * channels, billing entitlements). Read it through these helpers — never a bare
 * `process.env` check — so the meaning is centralized and greppable.
 *
 * No "server-only" marker: the literal mode is not a secret and a few client
 * components branch on it (e.g. hiding the BYOK provider UI in managed).
 */
export type PlantsMode = "selfhost" | "managed";

export function plantsMode(): PlantsMode {
  return process.env.PLANTS_MODE === "managed" ? "managed" : "selfhost";
}

export function isManaged(): boolean {
  return plantsMode() === "managed";
}

export function isSelfHost(): boolean {
  return plantsMode() === "selfhost";
}

export type AuthMode = "single" | "multi";

/**
 * Authentication mode.
 *   - "single" (the self-host DEFAULT): one implicit owner, **no login**. The
 *     app opens straight to the garden; your own network boundary (LAN / VPN /
 *     reverse proxy) is the access control. No `BETTER_AUTH_SECRET` needed.
 *   - "multi": real accounts — email/password (+ optional OAuth) via Better
 *     Auth, with per-user data isolation. For multi-user or internet-exposed
 *     installs. Set `AUTH_MODE=multi`.
 * Managed mode always implies multi-user.
 */
export function authMode(): AuthMode {
  const m = process.env.AUTH_MODE?.trim().toLowerCase();
  if (isManaged()) return "multi";
  if (m && !["single", "multi"].includes(m)) throw new Error("Use AUTH_MODE=single or multi");
  if (m === "multi") return "multi";
  if (m === "single") return "single";
  return "single";
}

export function isSingleUser(): boolean {
  return authMode() === "single";
}
