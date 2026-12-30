import "server-only";
import type { z } from "zod";
import { getOptionalUserId } from "@/lib/tenant";
import { isSameOriginRequest } from "@/lib/authGuard";
import { err } from "@/lib/result";

// City names and credentials belong in a small, same-origin POST body.
// Enforce the byte limit even when the client streams without Content-Length.
export async function readLookup<T>(
  req: Request,
  schema: z.ZodType<T>,
  limit: number,
  message: string,
): Promise<T | Response> {
  if (!isSameOriginRequest(req)) return Response.json(err("Search from Sprig."), { status: 403 });
  if (!(await getOptionalUserId())) return Response.json(err("Sign in again."), { status: 401 });
  const invalid = () => Response.json(err(message), { status: 400 });
  if (
    !req.body ||
    req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json" ||
    Number(req.headers.get("content-length")) > limit
  )
    return invalid();
  const reader = req.body.getReader();
  const bytes = new Uint8Array(limit);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.length > limit) {
        await reader.cancel();
        return invalid();
      }
      bytes.set(value, length);
      length += value.length;
    }
    const data = schema.safeParse(JSON.parse(new TextDecoder().decode(bytes.subarray(0, length))));
    return data.success ? data.data : invalid();
  } catch {
    return invalid();
  } finally {
    reader.releaseLock();
  }
}
