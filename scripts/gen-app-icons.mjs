// Rebuild the installable app icons from scripts/assets/app-icon-source.webp:
//   node scripts/gen-app-icons.mjs
// The source photo only survives as a disc (its square corners were lost before
// the first commit), so it cannot run to the edge of a square icon. It fades into
// the black field instead: one field edge to edge, no hard disc, and the launcher
// does the cutting. `reach` is where the photo ends, as a share of the icon width
// from the centre: a circle crop keeps 0.5, a maskable safe zone keeps 0.4.
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = fileURLToPath(new URL('..', import.meta.url));
const FADE_FROM = 0.84; // share of the photo's radius that stays at full strength

const ICONS = [
  { file: 'apple-touch-icon.png', size: 180, reach: 0.39 },
  { file: 'web-app-manifest-192x192.png', size: 192, reach: 0.39 },
  { file: 'web-app-manifest-512x512.png', size: 512, reach: 0.39 },
  { file: 'web-app-manifest-maskable-512x512.png', size: 512, reach: 0.36 },
];

for (const { file, size, reach } of ICONS) {
  const d = Math.round(size * reach * 2);
  const fade = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${d}" height="${d}"><defs><radialGradient id="f">` +
      `<stop offset="${FADE_FROM}" stop-color="#fff"/><stop offset="0.99" stop-color="#fff" stop-opacity="0"/>` +
      `</radialGradient></defs><rect width="${d}" height="${d}" fill="url(#f)"/></svg>`,
  );
  const photo = await sharp(`${root}scripts/assets/app-icon-source.webp`)
    .resize(d, d)
    .composite([{ input: fade, blend: 'dest-in' }])
    .png()
    .toBuffer();
  await sharp({ create: { width: size, height: size, channels: 3, background: '#000000' } })
    .composite([{ input: photo, gravity: 'centre' }])
    .removeAlpha()
    .png({ palette: true, quality: 90, effort: 10 })
    .toFile(`${root}public/${file}`);
  console.log(file);
}
