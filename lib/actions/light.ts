"use server";
import { requireUserId } from "@/lib/tenant";
import { aiBlockedReason, unavailable } from "@/lib/ai/availability";
import { ok, err } from "@/lib/result";
import { estimateLight } from "@/lib/ai/callSites";
import { visionUpload } from "@/lib/images";

/**
 * Estimate the light level of a spot from a single room photo. Wraps the
 * `estimateLight` AI call site. The caller can then apply the result to a room
 * via `setRoomLight`.
 */
export async function measureRoomLight(formData: FormData) {
  const userId = await requireUserId();
  const blocked = await aiBlockedReason(userId);
  if (blocked) return err(blocked);

  const file = formData.get("file");
  if (!(file instanceof File)) return err("No image provided.");

  try {
    // Downscale before the vision call — the room photo isn't stored, so the
    // card-sized WebP is all the model needs.
    const vision = await visionUpload(file);
    if (!vision) return err("Choose a readable JPEG, PNG, AVIF or WebP up to 10 MB.");
    const { base64, mimeType } = vision;
    const estimation = await estimateLight({ imageBase64: base64, mimeType });
    return ok(estimation);
  } catch {
    return err(unavailable);
  }
}
