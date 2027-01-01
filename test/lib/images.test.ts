import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { downscaleForVision, visionUpload } from "@/lib/images";
import { MAX_PHOTO_BYTES } from "@/lib/photo-input";

describe("AI photo copies", () => {
  it("sends a card-sized JPEG with transparency flattened on white", async () => {
    const png = await sharp({
      create: { width: 1600, height: 1200, channels: 4, background: "#00000000" },
    })
      .png()
      .toBuffer();
    const image = await visionUpload(new File([new Uint8Array(png)], "leaf.png", { type: "image/png" }));
    expect(image?.mimeType).toBe("image/jpeg");
    const output = sharp(Buffer.from(image!.base64, "base64"));
    expect(await output.metadata()).toMatchObject({ format: "jpeg", width: 1080, height: 810 });
    const pixel = await output.resize(1, 1).raw().toBuffer();
    expect([...pixel].every((channel) => channel >= 245)).toBe(true);
  });

  it("respects orientation, strips metadata and never enlarges a small image", async () => {
    const jpeg = await sharp({
      create: { width: 120, height: 80, channels: 3, background: "#537845" },
    })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    const image = await downscaleForVision(jpeg);
    const meta = await sharp(Buffer.from(image!.base64, "base64")).metadata();
    expect(meta).toMatchObject({ width: 80, height: 120 });
    expect(meta.exif).toBeUndefined();
  });

  it("never sends raw undecodable bytes or oversized uploads as a fallback", async () => {
    expect(await downscaleForVision(Buffer.from("not a photo"))).toBeNull();
    expect(await visionUpload(new File(["broken"], "leaf.png", { type: "image/png" }))).toBeNull();
    const file = new File([new Uint8Array(MAX_PHOTO_BYTES + 1)], "big.jpg", { type: "image/jpeg" });
    expect(await visionUpload(file)).toBeNull();
  });
});
