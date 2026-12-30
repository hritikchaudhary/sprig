import "server-only";
import webpush from "web-push";
import { and, eq, inArray, sql } from "drizzle-orm";
import { unscopedDb } from "@/lib/db";
import { pushSubscriptions } from "@/db/schema";
import { logger, captureError } from "@/lib/logger";

/**
 * Web Push (VAPID) delivery.
 *
 * This is the cross-platform push channel for the PWA: it works on iOS Safari
 * (16.4+, installed to Home Screen), Android, and desktop, with no third-party
 * service. It complements `lib/ntfy.ts` — the self-host owner can use either or
 * both; the managed/multi-tenant tier relies on this one (per-user, end-to-end
 * encrypted to the device).
 *
 * Keys: set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT`
 * (a `mailto:` or `https:` contact) in the environment. Generate a pair with
 * `npx web-push generate-vapid-keys`. When unset, push is silently inert.
 */

// A single per-action button shown on the notification. `url`/`method`/`body`
// let the service worker POST a signed snooze token without opening the app.
export type PushAction = {
  action: string; // stable id the SW matches on `notificationclick`
  title: string; // button label
  url: string;
  method?: "GET" | "POST" | "PUT";
  body?: string;
};

export type PushPayload = {
  title: string;
  body: string;
  /** Opened on plain notification click (no action button). */
  url?: string;
  /** Coalesces notifications on the device (e.g. one per plant+task). */
  tag?: string;
  actions?: PushAction[];
};

// A care reminder is fired with a fresh dueBucket each day, so giving the push
// gateway a full day to reach an offline phone (overnight, low battery) is the
// right trade — a watering nudge delivered hours late still beats a dropped one.
const PUSH_TTL_SECONDS = 24 * 60 * 60;

// Prune a subscription after this many CONSECUTIVE transient delivery failures
// (timeouts, 5xx) — the gateway never said 404/410, but it's effectively dead.
const MAX_FAILURES = 8;

let configured: boolean | null = null;

/** True when VAPID keys are present, so callers can skip work when inert. */
export function webPushConfigured(): boolean {
  if (configured !== null) return configured;
  const pub = process.env.VAPID_PUBLIC_KEY?.trim();
  const priv = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!pub || !priv) {
    configured = false;
    return false;
  }
  const subject =
    process.env.VAPID_SUBJECT?.trim() || "mailto:admin@example.com";
  try {
    webpush.setVapidDetails(subject, pub, priv);
    configured = true;
  } catch {
    captureError(new Error("Invalid VAPID configuration"), { scope: "push.vapid" });
    configured = false;
  }
  return configured;
}

/** The public VAPID key the browser needs to create a subscription. */
export function vapidPublicKey(): string | null {
  return webPushConfigured() ? process.env.VAPID_PUBLIC_KEY?.trim() ?? null : null;
}

/**
 * Send a push to every device the user has registered. Returns the number of
 * devices that accepted it. Never throws — delivery is best-effort and must not
 * sink the caller (the scheduler still records dedup if ntfy succeeded).
 *
 * Per-device bookkeeping is exact: only the subscriptions that ACCEPTED the
 * push get `lastUsedAt`/`failureCount` reset; permanently-gone ones (404/410)
 * are deleted; transient failures bump only that device's `failureCount` and
 * are pruned once they cross MAX_FAILURES.
 */
export async function sendWebPush(
  userId: string,
  payload: PushPayload,
  endpoint?:string,
): Promise<number> {
  if (!webPushConfigured()) return 0;

  try {
    const subs = await unscopedDb
      .select()
      .from(pushSubscriptions)
      .where(
        and(
          eq(pushSubscriptions.userId, userId),
          endpoint ? eq(pushSubscriptions.endpoint, endpoint) : undefined,
        ),
      );
    if (subs.length === 0) return 0;

    const body = JSON.stringify(payload);
    const deliveredIds: string[] = [];
    const deadIds: string[] = []; // gone (404/410) OR exhausted retries
    const transientIds: string[] = []; // bump failureCount, keep for now

    await Promise.all(
      subs.map(async (s) => {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            body,
            { TTL: PUSH_TTL_SECONDS, timeout:8000 },
          );
          deliveredIds.push(s.id);
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) {
            deadIds.push(s.id);
          } else if ((s.failureCount ?? 0) + 1 >= MAX_FAILURES) {
            deadIds.push(s.id);
            captureError(new Error("Push delivery exhausted"), { scope: "push.send.exhausted", status });
          } else {
            transientIds.push(s.id);
            captureError(new Error("Push delivery failed"), { scope: "push.send", status });
          }
        }
      }),
    );

    // Apply per-device state. All scoped by userId so we never touch another
    // tenant's rows, and by id so multi-device users stay independent.
    if (deadIds.length) {
      await unscopedDb
        .delete(pushSubscriptions)
        .where(
          and(
            eq(pushSubscriptions.userId, userId),
            inArray(pushSubscriptions.id, deadIds),
          ),
        );
      logger.info({ pruned: deadIds.length }, "[push] pruned dead subscriptions");
    }
    if (deliveredIds.length) {
      await unscopedDb
        .update(pushSubscriptions)
        .set({ lastUsedAt: Date.now(), failureCount: 0 })
        .where(
          and(
            eq(pushSubscriptions.userId, userId),
            inArray(pushSubscriptions.id, deliveredIds),
          ),
        );
    }
    if (transientIds.length) {
      await unscopedDb
        .update(pushSubscriptions)
        .set({ failureCount: sql`${pushSubscriptions.failureCount} + 1` })
        .where(
          and(
            eq(pushSubscriptions.userId, userId),
            inArray(pushSubscriptions.id, transientIds),
          ),
        );
    }

    return deliveredIds.length;
  } catch {
    // DB or unexpected failure — log and report zero deliveries, never throw.
    captureError(new Error("Push delivery could not be confirmed"), { scope: "push.sendWebPush" });
    return 0;
  }
}
