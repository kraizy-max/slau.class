// Makes public/slau-logo-light.png: the same logo recoloured for dark backgrounds (photos, dark mode),
// so it can sit directly on them with no white box behind it. The lettering becomes white and the
// emblem keeps its gold, with its crimson lifted to a brighter red. The transparency is untouched.
// Run with `npm run logo-light` after changing public/slau-logo.png.
import sharp from 'sharp';

// The emblem's box inside the wordmark (the same one scripts/make-icons.mjs uses).
const EMBLEM = { left: 266, top: 0, right: 434, bottom: 118 };

const { data, info } = await sharp('public/slau-logo.png').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const { width, height } = info;
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    if (data[i + 3] === 0) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const inEmblem = x >= EMBLEM.left && x < EMBLEM.right && y < EMBLEM.bottom;
    const isGold = r > 180 && g > 140 && b < 150 && g - b > 50;
    if (inEmblem) {
      const crimson = r - (g + b) / 2 > 55 && g < 150;
      if (crimson) {
        // brighter red, with the original's lightness kept so the edges stay smooth
        const k = Math.min(1, r / 178);
        data[i] = Math.round(244 * k);
        data[i + 1] = Math.round(78 * k + 20 * (1 - k));
        data[i + 2] = Math.round(92 * k + 20 * (1 - k));
      }
      // gold and the white lettering on the ribbon stay as they are
    } else if (!isGold) {
      data[i] = data[i + 1] = data[i + 2] = 255; // lettering -> white
    }
  }
}
await sharp(data, { raw: { width, height, channels: 4 } }).png({ compressionLevel: 9 }).toFile('public/slau-logo-light.png');
console.log('wrote public/slau-logo-light.png', width, 'x', height);
