// Builds the PWA icons from the SLAU logo's candle emblem.
// Run with `npm run icons` after changing the logo; the output is committed.
//
// The emblem is trimmed to its real edges, centred exactly, and sized to sit inside a
// circle of a set radius, so phones that crop icons to a circle (or a rounded square)
// never cut off the ribbon or the rays.
import sharp from 'sharp';

const SOURCE = 'public/slau-logo.png';
// The emblem sits in the middle of the 766x130 header logo. This box leaves out the
// lettering on both sides ("Lawrence" on the left, the "U" of "University" on the
// right) and the blue line of text underneath; the trim below tightens it.
const REGION = { left: 266, top: 0, width: 168, height: 117 };
const WHITE = { r: 255, g: 255, b: 255, alpha: 1 };

// Flatten onto white first so antialiased edges do not pick up a dark fringe when enlarged.
const flat = await sharp(SOURCE).extract(REGION).flatten({ background: WHITE }).png().toBuffer();
const trimmed = await sharp(flat).trim({ background: WHITE, threshold: 12 }).png().toBuffer({ resolveWithObject: true });
const emblem = { buffer: trimmed.data, width: trimmed.info.width, height: trimmed.info.height };
console.log(`emblem is ${emblem.width} x ${emblem.height}px after trimming`);

/**
 * radius: how far from the middle of the icon the emblem's corners may reach,
 * as a fraction of the icon size (0.5 would touch the edge of the square).
 */
async function icon(size, file, radius) {
  const diagonal = Math.hypot(emblem.width, emblem.height);
  const scale = (2 * radius * size) / diagonal;
  const width = Math.round(emblem.width * scale);
  const height = Math.round(emblem.height * scale);
  const resized = await sharp(emblem.buffer).resize(width, height, { kernel: 'lanczos3' }).sharpen({ sigma: 0.6 }).toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: WHITE } })
    .composite([{ input: resized, left: Math.round((size - width) / 2), top: Math.round((size - height) / 2) }])
    .png()
    .toFile(file);
  console.log('wrote', file, `(emblem ${width} x ${height})`);
}

// "maskable" keeps the emblem inside Android's safe zone (a circle of radius 40% of the
// icon); the others leave a little more room than that so circular launchers also fit it.
await icon(192, 'public/icons/icon-192.png', 0.44);
await icon(512, 'public/icons/icon-512.png', 0.44);
await icon(512, 'public/icons/icon-maskable-512.png', 0.4);
await icon(180, 'public/icons/apple-touch-icon.png', 0.46);
await icon(48, 'public/icons/favicon-48.png', 0.5);
