"use server";
import { requireUserId } from "@/lib/tenant";
import { aiBlockedReason, unavailable } from "@/lib/ai/availability";
import { ok, err } from "@/lib/result";
import { visionUpload } from "@/lib/images";
import { diagnosePlant } from "@/lib/ai/callSites";

/**
 * Single-scan health read for the add-plant flow: reuse the just-captured photo
 * (no plant exists yet) to assess overall condition and pick a sensible initial
 * health score. Best-effort — returns ok:false when AI is off or unavailable so
 * the add flow proceeds unchanged.
 */
export async function quickScanHealth(input: { file: File; canonicalName?: string | null }) {
  const userId = await requireUserId();
  const blocked = await aiBlockedReason(userId);
  if (blocked) return err(blocked);

  try {
    const image = await visionUpload(input.file);
    if (!image) return err("Choose a readable photo.");
    const diag = await diagnosePlant({
      plantId: null,
      imageBase64: image.base64,
      mimeType: image.mimeType,
      context: `A plant being added to the collection${
        input.canonicalName ? `: ${input.canonicalName}` : ""
      }. Assess its overall condition from the photo.`,
    });
    const healthScore = diag.urgency === "high" ? 45 : diag.urgency === "medium" ? 70 : 92;
    return ok({ urgency: diag.urgency, summary: diag.summary, healthScore });
  } catch {
    return err(unavailable);
  }
}
