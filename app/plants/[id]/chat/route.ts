import { chatMediaType } from "@/lib/chat-stream";
import type { ModelMessage } from "ai";
import { unscopedDb } from "@/lib/db";
import { and, eq } from "drizzle-orm";
import { plants } from "@/db/schema";
import { chatAboutPlant } from "@/lib/ai/callSites";
import { buildPlantContext } from "@/lib/ai/context";
import { getPlantPhotoDataUrls } from "@/lib/ai/plantPhotos";
import { z } from "zod";
import { aiAvailability, unavailable } from "@/lib/ai/availability";
import { isSameOriginRequest } from "@/lib/authGuard";
import { err } from "@/lib/result";
import { getOptionalUserId } from "@/lib/tenant";

const schema = z.strictObject({
  messages: z
    .array(z.strictObject({ role: z.enum(["user", "assistant"]), content: z.string().trim().min(1) }))
    .min(1)
    .max(50),
});
function failure(status: number, message: string) {
  return Response.json(err(message), { status });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!isSameOriginRequest(req)) return failure(403, "Open chat in Sprig.");
  const userId = await getOptionalUserId();
  if (!userId) return failure(401, "Sign in again.");
  const { id } = await ctx.params;
  const [plant] = await unscopedDb
    .select({ heroPhotoId: plants.heroPhotoId })
    .from(plants)
    .where(and(eq(plants.id, id), eq(plants.userId, userId)));
  if (!plant) return failure(403, "Plant unavailable.");
  const state = await aiAvailability(userId);
  if (state === "disabled") return failure(403, "AI tools are off.");
  if (state !== "ready") return failure(503, "Configure an AI provider in Settings.");
  if (Number(req.headers.get("content-length")) > 250000)
    return failure(413, "Start a shorter conversation.");
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (
    !parsed.success ||
    parsed.data.messages.at(-1)?.role !== "user" ||
    parsed.data.messages.reduce((n, m) => n + m.content.length, 0) > 50000
  )
    return failure(400, "Use up to 50 text messages and 50,000 characters. End with a question.");
  const body = parsed.data;
  const context = await buildPlantContext(userId, id);
  if (!context) return failure(404, "Plant not found.");
  // Attach up to 3 recent photos (hero first, then newest) so the assistant can
  // reason about change over time — e.g. comparing new growth against an older
  // shot — instead of a single frame. Bounded to keep payload/cost in check.
  const photoDataUrls = await getPlantPhotoDataUrls(userId, id, {
    max: 3,
    heroPhotoId: plant.heroPhotoId,
  });

  // Prepend a synthetic user→assistant exchange that anchors the chat with the
  // recent photos. Subsequent user messages can reference visible details.
  const n = photoDataUrls.length;
  const messagesWithPhoto: ModelMessage[] = n
    ? [
        {
          role: "user",
          content: [
            {
              type: "text",
              text:
                n === 1
                  ? "Here's a recent photo of the plant we're talking about. Use it for visual context when I ask questions."
                  : `Here are the ${n} most recent photos of the plant we're talking about (most recent first). Use them for visual context — you can compare them to discuss changes over time.`,
            },
            ...photoDataUrls.map((data) => ({ type: "file" as const, mediaType: "image", data })),
          ],
        },
        {
          role: "assistant",
          content:
            n === 1 ? "Got it — I can see the plant." : `Got it — I can see all ${n} photos of the plant.`,
        },
        ...body.messages,
      ]
    : body.messages;

  try {
    const stream = await chatAboutPlant({
      plantId: id,
      context,
      messages: messagesWithPhoto,
      signal: req.signal,
      framed: req.headers.get("accept") === chatMediaType,
    });
    return stream.toTextStreamResponse({ headers: { "Cache-Control": "no-store", Vary: "Accept" } });
  } catch {
    return failure(503, unavailable);
  }
}
