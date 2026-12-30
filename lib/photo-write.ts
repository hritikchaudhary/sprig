import "server-only";
import { z } from "zod";
import { validPhoto, PHOTO_REQUIREMENTS } from "@/lib/photo-input";
import { ok, err } from "@/lib/result";
import { captureError } from "@/lib/logger";
import { and, eq } from "drizzle-orm";
import { unscopedDb } from "@/lib/db";
import { photos, plants, rooms } from "@/db/schema";
import { deleteImage, processAndStore } from "@/lib/images";
import type { PlantPatch } from "@/lib/plant-write";

export type PhotoUpload = { plantId: string; file: File; setHero?: boolean; requestId?: string };
type AtomicEdit = Omit<PlantPatch, "canonicalName"> & { speciesId?: string | null };

// Only validated plant fields enter through updatePlant. The public photo
// action cannot pass a patch. A retry returns its receipt without replaying it.
export async function storePhoto(userId: string, opts: PhotoUpload, resolveEdit?: () => Promise<AtomicEdit>) {
  if (!opts || typeof opts.plantId !== "string" || !opts.plantId) return err("Choose a plant first.");
  if (!validPhoto(opts.file)) return err(PHOTO_REQUIREMENTS);
  if (
    !z.uuid().optional().safeParse(opts.requestId).success ||
    (opts.setHero !== undefined && typeof opts.setHero !== "boolean")
  )
    return err("Choose the photo again.");
  const requestId = opts.requestId ?? crypto.randomUUID();
  const target = and(eq(plants.id, opts.plantId), eq(plants.userId, userId));
  const sameUpload = and(
    eq(photos.plantId, opts.plantId),
    eq(photos.userId, userId),
    eq(photos.requestId, requestId),
  );
  const [plant] = await unscopedDb.select({ id: plants.id }).from(plants).where(target);
  if (!plant) return err("Plant not found.");

  // A lost response must never re-pin an old photo over a more recent choice.
  const [existing] = await unscopedDb.select({ id: photos.id }).from(photos).where(sameUpload);
  if (existing) return ok(existing.id);

  // Every attempt stages to independent, server-generated keys. Slow image
  // processing and storage never hold a row lock.
  const buffer = Buffer.from(await opts.file.arrayBuffer());
  const proc = await processAndStore({ plantId: opts.plantId, input: buffer }).catch(() => null);
  if (!proc) return err("Could not store this photo. Check the image and storage.");
  const cleanup = async () => {
    try {
      await deleteImage(opts.plantId, proc.id);
    } catch (error) {
      captureError(error, { scope: "photos.cleanup" });
    }
  };

  let saved: string | null;
  try {
    // Resolve species only for a new, staged cover. Retrying a receipt
    // must not start a provider request or add a draft to the catalog.
    const fields = await resolveEdit?.();
    saved = await unscopedDb.transaction(async (tx) => {
      const [owner] = await tx.select({ id: plants.id }).from(plants).where(target).for("update");
      if (!owner) return null;
      const [prior] = await tx.select({ id: photos.id }).from(photos).where(sameUpload);
      if (prior) return prior.id;
      if (fields?.roomId) {
        const [ownedRoom] = await tx
          .select({ id: rooms.id })
          .from(rooms)
          .where(and(eq(rooms.id, fields.roomId), eq(rooms.userId, userId)))
          .for("share");
        if (!ownedRoom) return null;
      }
      await tx.insert(photos).values({
        id: proc.id,
        userId,
        plantId: opts.plantId,
        requestId,
        filename: proc.id + "-full.webp",
        width: proc.width,
        height: proc.height,
        blurhash: proc.blurhash,
        sizeBytes: proc.sizeBytes,
        takenAt: Date.now(),
      });
      if (opts.setHero) {
        await tx
          .update(plants)
          .set({ ...fields, heroPhotoId: proc.id, updatedAt: Date.now() })
          .where(target);
      }
      return proc.id;
    });
  } catch (error) {
    captureError(error, { scope: "photos.insert" });
    // The database may have committed even when the connection was lost.
    try {
      const [row] = await unscopedDb.select({ id: photos.id }).from(photos).where(sameUpload);
      saved = row?.id ?? null;
    } catch (check) {
      captureError(check, { scope: "photos.cleanup" });
      return err("Could not confirm this upload. Check Photos or retry this upload.");
    }
    if (!saved) {
      await cleanup();
      return err("Could not save this photo. Please try again.");
    }
  }
  if (saved !== proc.id) await cleanup();
  if (!saved) return err("Plant no longer available. Photo was not added.");
  return ok(saved);
}
