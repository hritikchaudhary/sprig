import "server-only";
import crypto from "node:crypto";

/**
 * Constant-time comparison of the "x-shared-secret" request header against
 * PLANTS_SHARED_SECRET. Fails CLOSED: if the env var is unset/empty, or the
 * header is missing, this returns false. The length guard is required because
 * crypto.timingSafeEqual throws on unequal-length buffers.
 */
export function verifySharedSecret(req: Request): boolean {
  const secret = process.env.PLANTS_SHARED_SECRET?.trim();
  if (!secret) return false; // fail closed — no secret configured

  const provided = req.headers.get("x-shared-secret");
  if (!provided) return false;

  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(secret, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * True when the request originates from the app itself (same-origin). Used to
 * permit first-party browser actions (in-app data export/import) while blocking
 * cross-site/CSRF and unauthenticated external callers — without requiring the
 * server-to-server shared secret, which a browser link/fetch cannot attach.
 * Prefers the Sec-Fetch-Site fetch-metadata header; falls back to comparing the
 * Origin header against NEXT_PUBLIC_APP_ORIGIN. The calling route separately enforces ownership.
 */
export function isSameOriginRequest(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site) return site === "same-origin" || site === "none";
  const origin = req.headers.get("origin");
  const appOrigin = process.env.NEXT_PUBLIC_APP_ORIGIN;
  if (origin && appOrigin) return origin === appOrigin;
  return false;
}

/**
 * Action tokens authorize a single user-initiated action (e.g. a snooze tap
 * from a notification) WITHOUT embedding the raw shared secret in the
 * notification payload. The token is an HMAC-SHA256 over the canonicalized
 * payload + expiry, keyed by PLANTS_SHARED_SECRET. It is opaque, single-purpose,
 * and time-limited — knowing it does NOT reveal the secret.
 */
export type ActionTokenPayload = {
  plantId: string;
  taskType: string;
  days: number;
  // The owning user. Carried so the action endpoint can confirm the token's
  // target still belongs to the same tenant before mutating — defense in depth
  // on top of the HMAC (which only proves the SERVER minted it). Optional for
  // backward compatibility with any token minted before this field existed.
  userId?: string;
  scheduleId?: string;
  revision?: string;
};

const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function b64url(buf: Buffer): string {
  return buf.toString("base64url");
}

function canonical(payload: ActionTokenPayload, exp: number): string {
  // Stable field order so signing and verifying produce identical input.
  // `userId` is only included when present, so tokens minted without it keep
  // their original (userId-less) canonical form. Verification re-hashes the
  // received bytes, not this function, so old tokens still validate.
  return JSON.stringify({
    plantId: payload.plantId,
    taskType: payload.taskType,
    days: payload.days,
    ...(payload.userId ? { userId: payload.userId } : {}),
    scheduleId: payload.scheduleId, revision: payload.revision,
    exp,
  });
}

function hmac(input: string, key: string): Buffer {
  return crypto.createHmac("sha256", key).update(input).digest();
}

/**
 * Sign an action token. Returns null when no secret is configured (fail closed
 * — callers should then omit the action rather than ship an unsigned token).
 */
export function signActionToken(
  payload: ActionTokenPayload,
  ttlMs: number = DEFAULT_TTL_MS,
): string | null {
  const secret = process.env.PLANTS_SHARED_SECRET?.trim();
  if (!secret) return null;

  const exp = Date.now() + ttlMs;
  const body = canonical(payload, exp);
  const bodyB64 = b64url(Buffer.from(body, "utf8"));
  const sig = b64url(hmac(bodyB64, secret));
  return `${bodyB64}.${sig}`;
}

/**
 * Verify an action token. Returns the decoded payload on success, or null if
 * the token is malformed, the signature does not match (constant-time), the
 * secret is unset, or the token has expired.
 */
export function verifyActionToken(token: string): ActionTokenPayload | null {
  const secret = process.env.PLANTS_SHARED_SECRET?.trim();
  if (!secret) return null; // fail closed
  if (!token) return null;

  const dot = token.indexOf(".");
  if (dot <= 0 || dot === token.length - 1) return null;
  const bodyB64 = token.slice(0, dot);
  const sig = token.slice(dot + 1);

  const expected = b64url(hmac(bodyB64, secret));
  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(bodyB64, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const p = parsed as Record<string, unknown>;
  if (
    typeof p.plantId !== "string" ||
    typeof p.taskType !== "string" ||
    typeof p.days !== "number" ||
    typeof p.exp !== "number"
  )
    return null;
  if (p.userId !== undefined && typeof p.userId !== "string") return null;
  // Reject malformed/edge claims: days must be a positive, sane integer so a
  // signed token can never push nextDueAt backward or carry a fractional value.
  if (!Number.isInteger(p.days) || p.days < 1 || p.days > 365) return null;
  if (Date.now() > p.exp) return null;

  return {
    ...(typeof p.scheduleId === "string" && typeof p.revision === "string"
      ? { scheduleId: p.scheduleId, revision: p.revision }
      : {}),
    plantId: p.plantId,
    taskType: p.taskType,
    days: p.days,
    ...(typeof p.userId === "string" ? { userId: p.userId } : {}),
  };
}
