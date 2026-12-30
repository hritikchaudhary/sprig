import "server-only";
import { sendNotification, type NtfyOptions, type NtfyAction } from "@/lib/ntfy";
import { sendWebPush, type PushAction } from "@/lib/push";
import { isSingleUser } from "@/lib/mode";

/**
 * Deliver ONE logical notification to every channel a user has:
 *   - **ntfy** — the single-user owner’s optional topic.
 *   - **Web Push** — per-user, per-device, end-to-end encrypted. The channel
 *     the managed/multi-tenant tier relies on.
 *
 * Both run; the caller treats the notification as delivered (and records the
 * dedup marker) when AT LEAST ONE channel accepted it. If no channel is
 * configured/subscribed, it returns false so the scheduler retries next tick
 * (harmless — nothing was sent).
 *
 * Call sites pass the existing `NtfyOptions` shape, so wiring this in is a
 * drop-in replacement for `sendNotification` with the owning `userId` added.
 */

function slug(label: string): string {
  return (
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "action"
  );
}

// Map ntfy's action shape onto Web Push notification action buttons. Only the
// `http`/`view` fields the service worker understands are carried over.
function toPushActions(actions?: NtfyAction[]): PushAction[] | undefined {
  if (!actions || actions.length === 0) return undefined;
  return actions.map((a) =>
    a.action === "http"
      ? {
          action: slug(a.label),
          title: a.label,
          url: a.url,
          method: a.method ?? "POST",
          body: a.body,
        }
      : { action: slug(a.label), title: a.label, url: a.url },
  );
}

export async function notifyUser(userId: string, opts: NtfyOptions): Promise<boolean> {
  const pushPayload = {
    title: opts.title ?? "Sprig",
    body: opts.message,
    url: opts.clickUrl,
    // Coalesce re-notifications about the same thing on the device.
    tag: opts.notificationTag ?? opts.clickUrl ?? opts.title,
    actions: toPushActions(opts.actions),
  };

  // Managed/multi-tenant: ntfy posts to ONE shared topic, which would leak
  // every tenant's reminders to every subscriber — so use per-user Web Push
  // only. The notification counts as delivered only if a device accepted it.
  if (!isSingleUser()) {
    const pushCount = await sendWebPush(userId, pushPayload);
    return pushCount > 0;
  }

  // Single-user: fire both. Neither call throws (each swallows its own errors),
  // so Promise.all is safe and one channel's failure can't sink the other.
  const [ntfyOk, pushCount] = await Promise.all([sendNotification(opts), sendWebPush(userId, pushPayload)]);
  return ntfyOk || pushCount > 0;
}
