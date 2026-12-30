import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { downscaleForVision } from "@/lib/images";

// downscaleForVision shrinks a raw upload before it goes to a vision model, so
// the AI receives a card-sized WebP instead of a multi-MB camera buffer.
describe("downscaleForVision", () => {
  it("downscales a large image to a card-sized WebP", async () => {
    // 2000×1500 source — larger than the 1080 card bound on the long edge.
    const big = await sharp({
      create: {
        width: 2000,
        height: 1500,
        channels: 3,
        background: { r: 30, g: 130, b: 60 },
      },
    })
      .jpeg()
      .toBuffer();

    const { base64, mimeType } = await downscaleForVision(big, "image/jpeg");
    expect(mimeType).toBe("image/webp");

    const out = Buffer.from(base64, "base64");
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe("webp");
    // Long edge clamped to the card dimension (1080).
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBeLessThanOrEqual(1080);
  });

  it("does not enlarge an already-small image", async () => {
    const small = await sharp({
      create: {
        width: 400,
        height: 300,
        channels: 3,
        background: { r: 10, g: 10, b: 10 },
      },
    })
      .png()
      .toBuffer();

    const { base64, mimeType } = await downscaleForVision(small, "image/png");
    expect(mimeType).toBe("image/webp");
    const meta = await sharp(Buffer.from(base64, "base64")).metadata();
    expect(meta.width).toBe(400);
    expect(meta.height).toBe(300);
  });

  it("falls back to the original bytes + given mime when input isn't an image", async () => {
    const notAnImage = Buffer.from("definitely not an image", "utf8");
    const { base64, mimeType } = await downscaleForVision(notAnImage, "image/png");
    expect(mimeType).toBe("image/png");
    expect(Buffer.from(base64, "base64").toString("utf8")).toBe(
      "definitely not an image",
    );
  });
});
