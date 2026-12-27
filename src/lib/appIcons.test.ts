// App icons: one opaque dark field to the edge, and the artwork survives the
// launcher's circle crop (inscribed circle; W3C 40% safe zone for maskable).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

const pub = fileURLToPath(new URL('../../public', import.meta.url));
type Icon = { src: string; sizes: string; purpose?: string };
const manifest = JSON.parse(readFileSync(`${pub}/site.webmanifest`, 'utf8')) as { icons: Icon[] };
const DARK = 48;

async function measure(src: string) {
  const { data, info } = await sharp(pub + src).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const c = (w - 1) / 2;
  let clear = 0, litBorder = 0, reach = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (data[o + 3] < 255) clear++;
      if (0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2] <= DARK) continue;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) litBorder++;
      reach = Math.max(reach, Math.hypot(x - c, y - c) / w);
    }
  }
  return { size: `${w}x${h}`, clear, litBorder, reach };
}

const icons: Icon[] = [...manifest.icons, { src: '/apple-touch-icon.png', sizes: '180x180' }];

describe('installable app icons', () => {
  it.each(icons)('$src is one dark field with the artwork inside the crop', async ({ src, sizes, purpose }) => {
    const m = await measure(src);
    expect(m.size).toBe(sizes);
    expect(m.clear, 'transparent pixels: the launcher paints its own colour there').toBe(0);
    expect(m.litBorder, 'artwork touches the edge').toBe(0);
    expect(m.reach).toBeGreaterThan(0.25);
    expect(m.reach, 'circle crop clips the artwork').toBeLessThanOrEqual(purpose === 'maskable' ? 0.4 : 0.46);
  });

  it('declares a separate maskable file', () => {
    const files = (p: string) => manifest.icons.filter((i) => (i.purpose ?? 'any') === p).map((i) => i.src);
    expect(files('any').length).toBeGreaterThan(0);
    expect(files('maskable').length).toBeGreaterThan(0);
    expect(files('any')).not.toEqual(expect.arrayContaining(files('maskable')));
  });
});
