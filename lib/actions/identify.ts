"use server";
import { identifyPlant, suggestNicknames } from "@/lib/ai/callSites";
import { providerFailure, failureDescription } from "@/lib/ai/provider-failure";
import { requireUserId } from "@/lib/tenant";
import { aiBlockedReason, unavailable } from "@/lib/ai/availability";
import { ok, err } from "@/lib/result";
import { validPhoto, PHOTO_REQUIREMENTS } from "@/lib/photo-input";
import { visionUpload } from "@/lib/images";
import type { CreatePlantInput } from "@/lib/plant-write";
import { createPlant } from "./plants";

export async function suggestPlantNicknames(input: {
  canonicalName?: string | null;
  commonName?: string | null;
  avoid?: string[];
}) {
  // Gate the AI call: authenticate the caller (the real backstop behind the
  // optimistic cookie proxy in multi-user mode) and honour the AI kill-switch.
  const userId = await requireUserId();
  const blocked = await aiBlockedReason(userId);
  if (blocked) return err(blocked);
  try {
    const out = await suggestNicknames({
      canonicalName: input.canonicalName,
      commonName: input.commonName,
      avoid: input.avoid,
      count: 4,
    });
    return ok(out.names);
  } catch {
    return err(unavailable);
  }
}

export async function analyzePlantImage(formData: FormData) {
  // Gate the AI call: authenticate the caller and honour the AI kill-switch.
  const userId = await requireUserId();
  const blocked = await aiBlockedReason(userId);
  if (blocked) return err(blocked);
  const file = formData.get("file");
  if (!(file instanceof File)) return err("No image");

  const vision = await visionUpload(file);
  if (!vision) return err("Choose a readable JPEG, PNG, AVIF or WebP up to 10 MB.");

  try {
    const result = await identifyPlant({ imageBase64: vision.base64, mimeType: vision.mimeType });
    return ok({ candidates: result.candidates, notes: result.notes });
  } catch (error) {
    const reason = providerFailure(error);
    if (reason === "invalid")
      return err("The provider sent an unreadable identification. Retry or enter details manually.");
    if (reason === "timeout") return err("Identification timed out. Retry or enter details manually.");
    if (reason === "unknown") return err("Identification failed. Retry or enter details manually.");
    const hint =
      reason === "vision"
        ? "Choose a vision model in Settings → AI providers, then retry."
        : "You can still enter details manually.";
    return err(failureDescription(reason) + " " + hint);
  }
}

/**
 * Create a plant WITHOUT a photo or AI identification — the manual escape hatch
 * for when no AI provider is configured (or the user just wants to type it in).
 * createPlant treats the image and species as optional: if a canonicalName is
 * given and AI is available it still backfills a care profile + schedules,
 * otherwise the plant is created bare and the user can fill in details later.
 */
export async function createPlantManual(input: {
  requestId?: string;
  watering?: CreatePlantInput["watering"];
  nickname: string;
  emoji?: string;
  canonicalName?: string | null;
  roomId?: string | null;
  acquisitionSource?: "bought" | "gifted" | "propagated" | "found" | "other";
}) {
  return createPlant({
    requestId: input.requestId,
    watering: input.watering,
    nickname: input.nickname,
    emoji: input.emoji ?? null,
    canonicalName: input.canonicalName?.trim() || null,
    roomId: input.roomId ?? null,
    acquisitionSource: input.acquisitionSource,
    acquisitionDate: Date.now(),
  });
}

export async function createPlantFromAnalysis(input: {
  requestId?: string;
  photoRequestId?: string;
  watering?: CreatePlantInput["watering"];
  file: File;
  nickname: string;
  emoji?: string;
  canonicalName?: string | null;
  commonName?: string | null;
  roomId?: string | null;
  acquisitionSource?: "bought" | "gifted" | "propagated" | "found" | "other";
  healthScore?: number | null;
}) {
  await requireUserId();
  if (!validPhoto(input.file)) return err(PHOTO_REQUIREMENTS);
  const buffer = Buffer.from(await input.file.arrayBuffer());
  const id = await createPlant({
    requestId: input.requestId,
    watering: input.watering,
    nickname: input.nickname,
    emoji: input.emoji ?? null,
    canonicalName: input.canonicalName ?? null,
    commonName: input.commonName ?? null,
    roomId: input.roomId ?? null,
    acquisitionSource: input.acquisitionSource,
    acquisitionDate: Date.now(),
    healthScore: input.healthScore ?? null,
    imageFile: { buffer, mimeType: input.file.type, requestId: input.photoRequestId },
  });
  return id;
}
