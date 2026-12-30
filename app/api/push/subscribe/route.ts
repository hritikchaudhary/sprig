import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { pushSubscriptions } from "@/db/schema";
import { unscopedDb as db } from "@/lib/db";
import { endpoint, pushRequest } from "@/lib/push-request";
import { webPushConfigured } from "@/lib/push";
import { ok, err } from "@/lib/result";

const body = z.object({
  endpoint,
  keys: z.object({ p256dh: z.string().min(1).max(256), auth: z.string().min(1).max(256) }),
  verifyOnly: z.boolean().optional(),
});

export async function POST(req: Request) {
  return pushRequest(req, body, "push.subscribe", async (userId, input) => {
    if (input.verifyOnly) {
      const [row] = await db
        .select({ id: pushSubscriptions.id })
        .from(pushSubscriptions)
        .where(
          and(
            eq(pushSubscriptions.userId, userId),
            eq(pushSubscriptions.endpoint, input.endpoint),
            eq(pushSubscriptions.p256dh, input.keys.p256dh),
            eq(pushSubscriptions.auth, input.keys.auth),
          ),
        );
      return ok({ subscribed: !!row });
    }
    if (!webPushConfigured()) return err("Push is not configured on this server.");
    // A browser can be reused by another account. Only an intentional
    // enrollment moves the unique endpoint, never a passive status check.
    const values = { userId, ...input.keys, lastUsedAt: Date.now(), failureCount: 0 };
    await db
      .insert(pushSubscriptions)
      .values({ ...values, endpoint: input.endpoint })
      .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: values });
    return ok({ subscribed: true });
  });
}
