// The root layout names static files by hand; a renamed or deleted one is a
// silent 404 (no icon, no analytics, no install prompt), so each must exist.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const root = join(__dirname, '../..');
const layout = readFileSync(join(__dirname, 'layout.tsx'), 'utf8');
const inPublic = (path: string) => existsSync(join(root, 'public', path));

it('every local file the layout points at is served', () => {
  const paths = Array.from(layout.matchAll(/(?:href|src|url):?\s*[=:]\s*"(\/[\w./-]+\.\w+)"/g), (m) => m[1]);
  expect(paths).toEqual(expect.arrayContaining(['/og-image.png', '/site.webmanifest', '/dawn-analytics.js', '/favicon.svg']));
  expect(paths.filter((p) => !inPublic(p))).toEqual([]);
});

it('the web manifest can be installed: name, standalone display and icons that exist', () => {
  const manifest = JSON.parse(readFileSync(join(root, 'public/site.webmanifest'), 'utf8'));
  expect(manifest.name || manifest.short_name).toBeTruthy();
  expect(manifest.display).toBe('standalone');
  const icons: { src: string; sizes: string }[] = manifest.icons;
  expect(icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
  expect(icons.filter((i) => !inPublic(i.src))).toEqual([]);
});
