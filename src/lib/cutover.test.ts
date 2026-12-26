import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ZONES } from '../../scripts/cf-scope-check.mjs';
import nextConfig from '../../next.config.mjs';

const root = join(__dirname, '..', '..');
const wrangler = JSON.parse(
  readFileSync(join(root, 'wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, ''),
);

describe('moneyrate is served by the Worker, not Vercel', () => {
  it('routes every host the preflight checks, and keeps the test host', () => {
    const routed = wrangler.routes.map((r: { pattern: string; zone_name: string }) => [r.pattern, r.zone_name]);
    expect(routed).toEqual(Object.entries(ZONES).map(([host, zone]) => [`${host}/*`, zone]));
    expect(wrangler.workers_dev).toBe(true);
  });
  it('sends www to the apex, which Vercel used to do', async () => {
    const [www] = await nextConfig.redirects();
    expect(www).toMatchObject({ has: [{ type: 'host', value: 'www.moneyrate.lol' }], destination: 'https://moneyrate.lol/:path*', permanent: true });
  });
  it('has no vercel.json, so only the Worker cron emails alerts', () => {
    expect(existsSync(join(root, 'vercel.json'))).toBe(false);
  });
});
