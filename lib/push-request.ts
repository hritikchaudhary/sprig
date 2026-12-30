import "server-only";
import { z } from "zod";
import { getOptionalUserId } from "@/lib/tenant";
import { isSameOriginRequest } from "@/lib/authGuard";
import { captureError } from "@/lib/logger";
import { err, type Result } from "@/lib/result";

export const endpoint = z
  .string()
  .url()
  .max(2048)
  .startsWith("https://")
  .refine((value) => {
    const url = new URL(value);
    return !url.username && !url.password && !!url.pathname.slice(1);
  });

// Every mutation needs an authenticated same-origin request. Never put a
// capability URL, gateway response or subscription keys into a log message.
export async function pushRequest<T, R>(
  request: Request,
  schema: z.ZodType<T>,
  scope: string,
  handle: (owner: string, body: T) => Promise<Result<R>>,
) {
  if (!isSameOriginRequest(request))
    return Response.json(err("Open Sprig to manage notifications."), { status: 403 });
  const userId = await getOptionalUserId();
  if (!userId) return Response.json(err("Sign in again."), { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json(err("Invalid subscription. Enable this device again."), { status: 400 });
  try {
    const result = await handle(userId, parsed.data);
    return Response.json(result, { status: result.ok ? 200 : 503 });
  } catch {
    captureError(new Error("Push operation failed"), { scope });
    return Response.json(err("Could not update notifications. Try again."), { status: 500 });
  }
}
