import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import nextConfig from '../../next.config.mjs';
import { POPULAR_PAIRS } from './pairs';
import { CHART_DAILY_LIMIT, FREE_DAILY_LIMIT, PAID_DAILY_LIMIT } from './rateLimit';
import { translations } from './translations';

// The README, llms.txt and package.json make claims about the code. Each claim
// that has gone stale before, or would mislead a reader, is held here.
// `it.fails` marks a claim that is wrong today: it turns red once the claim is
// fixed, so change it to `it` then.
const root = join(__dirname, '../..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const pkg = JSON.parse(read('package.json'));
const llms = read('public/llms.txt');
const major = (range: string) => Number(range.match(/\d+/)?.[0]);

describe.each(['README.md', 'README.en.md'])('%s', (file) => {
  const readme = read(file);

  it('counts the languages the app ships', () => {
    const claimed = readme.match(/\*\*🌍 (\d+) /)?.[1];
    expect(Number(claimed)).toBe(Object.keys(translations).length);
  });

  it('lists only npm scripts that exist', () => {
    const scripts = Array.from(readme.matchAll(/^npm (?:run )?([\w:]+)/gm), (m) => m[1]);
    expect(scripts.length).toBeGreaterThan(0);
    expect(scripts.filter((s) => !pkg.scripts[s])).toEqual([]);
  });

  it.fails('BUG: names the Next.js and React versions in package.json', () => {
    const claimed = [/Next\.js (\d+)/, /React (\d+)/].map((re) => Number(readme.match(re)?.[1]));
    expect(claimed).toEqual([major(pkg.dependencies.next), major(pkg.dependencies.react)]);
  });
});

describe('llms.txt', () => {
  it('states the rate limits the API enforces', () => {
    const n = (limit: number) => limit.toLocaleString('en-US');
    expect(llms).toContain(`${n(FREE_DAILY_LIMIT)} /api/convert requests/day/IP`);
    expect(llms).toContain(`${n(PAID_DAILY_LIMIT)} requests/day/IP`);
    expect(llms).toContain(`Rate-limited: ${n(CHART_DAILY_LIMIT)} requests/day/IP`);
  });

  it.fails('BUG: counts the pair pages in the sitemap', () => {
    const claimed = llms.match(/(\d+) popular \/convert/)?.[1];
    expect(Number(claimed)).toBe(POPULAR_PAIRS.length);
  });

  it.fails('BUG: shows the source field /api/convert answers with', () => {
    expect(llms).toMatch(/Response: `\{[^`]*"source":/);
  });
});

describe('package.json', () => {
  // Next 16 removed `next lint`; the word is now read as a project directory.
  it.fails('BUG: the lint script runs a command that still exists', () => {
    expect(major(pkg.dependencies.next)).toBeGreaterThanOrEqual(16);
    expect(pkg.scripts.lint).not.toMatch(/\bnext lint\b/);
  });
});

describe('what the API docs offer', () => {
  // /api-docs#embed tells other sites to put /embed in an iframe, but the headers
  // for every path forbid framing, so browsers refuse to show it.
  it.fails('BUG: another site can frame /embed', async () => {
    const rules = await nextConfig.headers();
    const rule = rules.filter((r) => r.source === '/:path*' || r.source.startsWith('/embed')).at(-1);
    const csp = rule?.headers.find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
    expect(csp).not.toContain("frame-ancestors 'none'");
  });

  // Client pages cannot export metadata, so these inherit the root layout's
  // canonical "/" and tell search engines they are copies of the home page.
  it.fails.each(['trip', 'compare', 'batch', 'chart'])('BUG: /%s has metadata of its own', (page) => {
    const dir = join(root, 'src/app', page);
    const sources = ['layout.tsx', 'page.tsx'].map((f) => join(dir, f)).filter((f) => existsSync(f));
    expect(sources.some((f) => /export (const metadata|(async )?function generateMetadata)/.test(readFileSync(f, 'utf8')))).toBe(true);
  });
});
