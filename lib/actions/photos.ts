"use server";
import { storePhoto, type PhotoUpload } from "@/lib/photo-write";
import { ok, err } from "@/lib/result";
import { refreshCare } from "@/lib/care";
import { captureError } from "@/lib/logger";
import { hasOwnerConflict, ownershipError } from "@/lib/garden-ownership";
import { and, desc, eq } from "drizzle-orm";
import { unscopedDb } from "@/lib/db";
import { requireUserId } from "@/lib/tenant";
import { photos, plants } from "@/db/schema";
import { deleteImage } from "@/lib/images";

export async function addPhoto(opts: PhotoUpload) {
  const result = await storePhoto(await requireUserId(), opts);
  if (result.ok) refreshCare(opts.plantId);
  return result;
}

async function changePhoto(plantId: string, photoId: string, remove: boolean) {
  const userId = await requireUserId();
  const result = await unscopedDb.transaction(async (tx) => {
    const target = and(eq(plants.id, plantId), eq(plants.userId, userId));
    const [plant] = await tx.select().from(plants).where(target).for("update");
    if (!plant) return err("Plant not found.");
    const owned = and(eq(photos.plantId, plantId), eq(photos.userId, userId));
    const match = and(owned, eq(photos.id, photoId));
    const [photo] = await tx.select().from(photos).where(match).for("update");
    if (!photo) return err("Photo not found on this plant.");
    if (remove && (await hasOwnerConflict(tx, userId, { table: "photos", id: photo.id })))
      return err(ownershipError);
    if (remove) await tx.delete(photos).where(match);
    if (!remove || plant.heroPhotoId === photoId) {
      const [replacement] = remove
        ? await tx.select().from(photos).where(owned).orderBy(desc(photos.takenAt)).limit(1)
        : [photo];
      await tx
        .update(plants)
        .set({ heroPhotoId: replacement?.id ?? null, updatedAt: Date.now() })
        .where(target);
    }
    return ok({ warning: null });
  });
  if (result.ok) {
    refreshCare(plantId);
    if (remove)
      try {
        await deleteImage(plantId, photoId);
      } catch (error) {
        captureError(error, { scope: "photos.cleanup" });
        return ok({ warning: "Photo removed. Ask the operator to check storage cleanup." });
      }
  }
  return result;
}

export async function setHeroPhoto(plantId: string, photoId: string) {
  return changePhoto(plantId, photoId, false);
}
export async function deletePhoto(plantId: string, photoId: string) {
  return changePhoto(plantId, photoId, true);
}
