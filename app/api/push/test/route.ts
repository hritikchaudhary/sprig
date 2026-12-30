import { z } from "zod";
import { sendWebPush, webPushConfigured } from "@/lib/push";
import { endpoint, pushRequest } from "@/lib/push-request";
import { ok, err } from "@/lib/result";

export async function POST(req: Request) {
  return pushRequest(req, z.object({ endpoint }), "push.test", async (userId, input) => {
    if (!webPushConfigured()) return err("Push is not configured on this server.");
    const delivered = await sendWebPush(
      userId,
      {
        title: "🌿 Sprig",
        body: "Push notifications are working on this device.",
        url: "/settings/notifications",
        tag: "sprig-test",
      },
      input.endpoint,
    );
    return delivered === 1
      ? ok({ delivered })
      : err("Could not deliver the test. Check this device’s subscription and try again.");
  });
}
