import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { unscopedDb } from "@/lib/db";
import { pushSubscriptions } from "@/db/schema";
import { endpoint, pushRequest } from "@/lib/push-request";
import { ok } from "@/lib/result";

export async function POST(req: Request) {
  return pushRequest(req, z.object({ endpoint }), "push.unsubscribe", async (userId, input) => {
    await unscopedDb
      .delete(pushSubscriptions)
      .where(and(eq(pushSubscriptions.endpoint, input.endpoint), eq(pushSubscriptions.userId, userId)));
    return ok(null);
  });
}
