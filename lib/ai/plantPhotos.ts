import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { unscopedDb } from "@/lib/db";
import { aiAvailability, aiEnabled } from "./availability";
import { photos, plants } from "@/db/schema";
import { storage } from "@/lib/storage";
import { downscaleForVision } from "@/lib/images";

/**
 * Load recent plant photos as base64 `data:` URLs for AI vision context.
 *
 * Hero first (when `heroPhotoId` is given and present among the recent set),
 * then newest-first, de-duplicated, capped at `max`. Photos whose card file is
 * missing/unreadable are skipped, so the result length may be < max.
 *
 * Only images owned by the authenticated or scheduled account are eligible.
 */
export async function getPlantPhotoDataUrls(
  userId: string,
  plantId: string,
  opts: { max: number; heroPhotoId?: string | null },
): Promise<string[]> {
  if (opts.max <= 0 || (await aiAvailability(userId)) !== "ready") return [];
  const candidates = await unscopedDb
    .select({ id: photos.id })
    .from(photos)
    .innerJoin(plants, and(eq(plants.id, photos.plantId), eq(plants.userId, userId)))
    .where(and(eq(photos.plantId, plantId), eq(photos.userId, userId)))
    .orderBy(desc(photos.takenAt))
    .limit(opts.max + 3);

  // Hero first when it's in the recent window, then the rest newest-first.
  const ordered = [
    ...(opts.heroPhotoId ? candidates.filter((c) => c.id === opts.heroPhotoId) : []),
    ...candidates.filter((c) => c.id !== opts.heroPhotoId),
  ];

  const urls: string[] = [];
  for (const p of ordered) {
    if (urls.length >= opts.max) break;
    if (!(await aiEnabled(userId))) return [];
    try {
      const buf = await storage.get(`${plantId}/${p.id}-card.webp`);
      if (!buf) continue;
      const visionImage = await downscaleForVision(buf);
      if (!visionImage) continue;
      urls.push(`data:${visionImage.mimeType};base64,${visionImage.base64}`);
    } catch {
      // Unreadable file — skip and try the next candidate.
    }
  }
  return urls;
}
