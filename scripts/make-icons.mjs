// Builds the PWA icons from the SLAU logo's candle emblem.
// Run with `npm run icons` after changing the logo; the output is committed.
import sharp from 'sharp';

const SOURCE = 'public/slau-logo.png';
// The emblem (candle, rays and book) sits in the middle of the 766x130 header logo.
const EMBLEM = { left: 272, top: 0, width: 164, height: 116 };
const BACKGROUND = { r: 255, g: 255, b: 255, alpha: 1 };

const emblem = await sharp(SOURCE).extract(EMBLEM).png().toBuffer();

async function icon(size, file, contentRatio) {
  const inner = Math.round(size * contentRatio);
  const resized = await sharp(emblem)
    .resize(inner, inner, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 0 } })
    .toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: BACKGROUND } })
    .composite([{ input: resized, gravity: 'center' }])
    .png()
    .toFile(file);
  console.log('wrote', file);
}

// "any" icons use most of the square; "maskable" icons keep the emblem inside
// the central safe zone so Android's circular or rounded masks do not cut it.
await icon(192, 'public/icons/icon-192.png', 0.86);
await icon(512, 'public/icons/icon-512.png', 0.86);
await icon(512, 'public/icons/icon-maskable-512.png', 0.62);
await icon(180, 'public/icons/apple-touch-icon.png', 0.8);
await icon(48, 'public/icons/favicon-48.png', 0.95);
