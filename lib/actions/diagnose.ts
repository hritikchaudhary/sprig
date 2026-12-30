"use server";
import { and, eq } from "drizzle-orm";
import { unscopedDb } from "@/lib/db";
import { requireUserId } from "@/lib/tenant";
import { aiBlockedReason, unavailable } from "@/lib/ai/availability";
import { ok, err } from "@/lib/result";
import { plants } from "@/db/schema";
import { diagnosePlant } from "@/lib/ai/callSites";
import { buildPlantContext } from "@/lib/ai/context";
import { visionUpload } from "@/lib/images";

/**
 * Diagnose a plant's health from a photo + its care history. Wraps the
 * `diagnosePlant` AI call site. Returns the structured diagnosis, or a
 * user-facing error string (no throw for expected failures).
 */
export async function diagnosePlantHealth(formData: FormData) {
  const userId = await requireUserId();
  const blocked = await aiBlockedReason(userId);
  if (blocked) return err(blocked);

  const plantId = formData.get("plantId");
  const file = formData.get("file");
  if (typeof plantId !== "string") return err("Missing plant.");
  if (!(file instanceof File)) return err("No image provided.");

  // Ownership check before touching anything plant-scoped.
  const [owned] = await unscopedDb
    .select({ id: plants.id })
    .from(plants)
    .where(and(eq(plants.id, plantId), eq(plants.userId, userId)))
    .limit(1);
  if (!owned) return err("Plant not found.");

  try {
    // Downscale before the vision call — the diagnosis photo isn't stored here,
    // so the card-sized WebP is all the model needs.
    const vision = await visionUpload(file);
    if (!vision) return err("Choose a readable JPEG, PNG, AVIF or WebP up to 10 MB.");
    const { base64, mimeType } = vision;
    const context = (await buildPlantContext(userId, plantId)) ?? "No additional context available.";
    const diagnosis = await diagnosePlant({
      plantId,
      imageBase64: base64,
      mimeType,
      context,
    });
    return ok(diagnosis);
  } catch {
    return err(unavailable);
  }
}
