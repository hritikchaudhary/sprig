import sharp from "sharp";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const PUBLIC = path.join(ROOT, "public");

// Twitter Twemoji is a fully-colored vector emoji set (CC-BY 4.0). 1FAB4 is 🪴.
// We rasterize it ourselves at various sizes so iOS home-screen icons end up
// in color (sharp/libvips can't render Apple Color Emoji directly).
// Twemoji v14.0.2 from Twitter and contributors. See THIRD_PARTY_NOTICES.md.
// Rebuild from the reviewed source in Git, without contacting a CDN.
const TWEMOJI_HASH = "6a0ec4dc18a505ff467c5cdc3e2c97e4b0d94a0caf2a4f2937059039bae308cb";
const EMOJI_CACHE = path.join(ROOT, "scripts", "twemoji-1fab4.svg");

const BG_COLOR = "#E9F8E9";
const OUTPUTS = [
  { name: "icon-192.png", size: 192 },
  { name: "icon-512.png", size: 512 },
  { name: "apple-touch-icon.png", size: 180 },
  { name: "favicon-32.png", size: 32 },
  { name: "favicon-16.png", size: 16 },
];

async function main() {
  const emojiSvg = await fs.readFile(EMOJI_CACHE, "utf8");
  if (createHash("sha256").update(emojiSvg).digest("hex") !== TWEMOJI_HASH) {
    throw new Error("The icon source changed. Check its origin and attribution before rebuilding.");
  }
  for (const { name, size } of OUTPUTS) {
    const inset = Math.round(size * 0.14);
    const inner = size - 2 * inset;
    const radius = Math.round(size * 0.22);

    // Background square with rounded corners
    const bgSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" rx="${radius}" fill="${BG_COLOR}"/></svg>`;

    // Render the emoji at inner size, transparent background
    const emojiPng = await sharp(Buffer.from(emojiSvg), { density: 600 })
      .resize(inner, inner, {
        fit: "contain",
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .png()
      .toBuffer();

    await sharp(Buffer.from(bgSvg), { density: 600 })
      .resize(size, size)
      .composite([{ input: emojiPng, top: inset, left: inset }])
      .png({ compressionLevel: 9, quality: 95 })
      .toFile(path.join(PUBLIC, name));

    console.log(`[icons] ${name} (${size}px)`);
  }

  // Also embed twemoji in the master icon.svg so browser tabs show the same
  // color emoji as the home-screen icon.
  const masterSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="112" fill="${BG_COLOR}"/>
  <g transform="translate(72 72) scale(${368 / 36})">
    ${emojiSvg
      .replace(/<\?xml[^?]+\?>/, "")
      .replace(/<svg[^>]*>/, "")
      .replace(/<\/svg>/, "")}
  </g>
</svg>
`;
  await fs.writeFile(path.join(PUBLIC, "icon.svg"), masterSvg);
  console.log("[icons] icon.svg updated with embedded twemoji");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
