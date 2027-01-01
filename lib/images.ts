import {validPhoto, MAX_PHOTO_BYTES} from "@/lib/photo-input";
import "server-only";
import sharp from "sharp";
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

async function blurhashFor(image: sharp.Sharp): Promise<string> {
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

/**
 * Downscale a raw image upload to a vision-friendly WebP for an AI call —
 * WITHOUT storing it. Phone photos are 3-5MB; vision models bill by image area
 * (tiles), so sending the card-sized variant (~100-150KB at 1080px) instead of
 * the raw buffer cuts vision tokens, latency, and bandwidth with no perceptible
 * loss at the model's analysis resolution. Falls back to the original bytes if
 * sharp cannot decode the input (e.g. an exotic format) so the call still
 * proceeds.
 */
export async function downscaleForVision(
  input: Buffer,
  fallbackMimeType = "image/jpeg",
): Promise<{ base64: string; mimeType: string }> {
  try {
    const out = await sharp(input, { failOn: "none" })
      .rotate()
      .resize(SIZES.card, SIZES.card, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: QUALITY.card, effort: 6, smartSubsample: true })
      .toBuffer();
    return { base64: out.toString("base64"), mimeType: "image/webp" };
  } catch {
    return { base64: input.toString("base64"), mimeType: fallbackMimeType };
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

// Never pass an undecodable file, its original metadata or a user-controlled
// MIME type to a provider. Only a locally encoded WebP can leave this helper.
export async function visionUpload(file:File){
  if(!validPhoto(file))return null;
  try{
    const input=Buffer.from(await file.arrayBuffer());
    const image=sharp(input,{limitInputPixels:50_000_000});
    const meta=await image.metadata();
    if(!["jpeg","png","webp","heif"].includes(meta.format??""))return null;
    const output=await image.rotate().resize(SIZES.card,SIZES.card,{fit:"inside",withoutEnlargement:true})
      .webp({quality:QUALITY.card,effort:6,smartSubsample:true}).toBuffer();
    return {base64:output.toString("base64"),mimeType:"image/webp"};
  }catch{return null}
}
