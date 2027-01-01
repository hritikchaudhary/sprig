import {validPhoto, MAX_PHOTO_BYTES} from "@/lib/photo-input";
import "server-only";
import sharp, { type Sharp } from "sharp";
import { encode as encodeBlurhash } from "blurhash";
import { storage } from "@/lib/storage";
import { IMAGE_SIZES, type ImageSize } from "@/lib/imagePaths";

// Tuned for "Google Photos storage saver" feel — quality high enough that the
// difference is invisible at viewing sizes, but file sizes drop ~70% vs the
// originals from a modern phone camera (~3-5MB JPG → ~400-700KB WebP for full,
// ~120KB for card, ~20KB for thumb).
const SIZES = {
  thumb: 320,
  card: 1080,
  full: 1920,
} as const;
const QUALITY: Record<ImageSize, number> = {
  thumb: 70,
  card: 78,
  full: 82,
};


export type ProcessedImage = {
  id: string;
  width: number;
  height: number;
  blurhash: string;
  sizeBytes: number;
};

async function blurhashFor(image: Sharp): Promise<string> {
  const { data, info } = await image
    .clone()
    .raw()
    .ensureAlpha()
    .resize(32, 32, { fit: "inside" })
    .toBuffer({ resolveWithObject: true });
  return encodeBlurhash(
    new Uint8ClampedArray(data),
    info.width,
    info.height,
    4,
    3,
  );
}

export async function processAndStore(opts: {
  plantId: string;
  input: Buffer;
  id?: string;
}): Promise<ProcessedImage> {
  const id = opts.id ?? crypto.randomUUID();

  if (!opts.input.length || opts.input.length>MAX_PHOTO_BYTES) throw Error("Invalid image size");
  const src = sharp(opts.input, { limitInputPixels: 50_000_000 }).rotate();
  const meta = await src.metadata();
  if (!["jpeg","png","webp","heif"].includes(meta.format??"")) throw Error("Unsupported photo format");
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;

  let fullBytes = 0;
  try {
    for (const name of IMAGE_SIZES) {
      const dim = SIZES[name];
      const out = await src
        .clone()
        .resize(dim, dim, { fit: "inside", withoutEnlargement: true })
        .webp({
          quality: QUALITY[name],
          effort: 6,
          smartSubsample: true,
        })
        .toBuffer();
      if (name === "full") fullBytes = out.length;
      await storage.put(`${opts.plantId}/${id}-${name}.webp`, out, "image/webp");
    }

    const blurhash = await blurhashFor(src);

    return { id, width, height, blurhash, sizeBytes: fullBytes };
  } catch (error) {
    await deleteImage(opts.plantId, id);
    throw error;
  }
}

/** Create a bounded, metadata-free JPEG for AI vision without changing stored photos. */
export async function downscaleForVision(input: Buffer) {
  if (!input.length || input.length > MAX_PHOTO_BYTES) return null;
  try {
    const image = sharp(input, { limitInputPixels: 50_000_000, failOn: "error" });
    const meta = await image.metadata();
    if (!["jpeg", "png", "webp", "heif"].includes(meta.format ?? "")) return null;
    const output = await image
      .rotate()
      .resize(SIZES.card, SIZES.card, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .jpeg({ quality: QUALITY.card, mozjpeg: true })
      .toBuffer();
    return { base64: output.toString("base64"), mimeType: "image/jpeg" };
  } catch {
    return null;
  }
}

export async function deletePlantImages(plantId: string): Promise<void> {
  await storage.deletePrefix(plantId);
}

export async function deleteImage(plantId: string, id: string): Promise<void> {
  // All three objects are independent. Wait for every attempt before reporting partial cleanup.
  const results = await Promise.allSettled(
    IMAGE_SIZES.map((size) => storage.delete(`${plantId}/${id}-${size}.webp`)),
  );
  if (results.some((result) => result.status === "rejected")) throw Error("Image cleanup was incomplete.");
}

// Never pass undecodable input, original metadata or a user-controlled MIME to a provider.
export async function visionUpload(file: File) {
  if (!validPhoto(file)) return null;
  try {
    return downscaleForVision(Buffer.from(await file.arrayBuffer()));
  } catch {
    return null;
  }
}
