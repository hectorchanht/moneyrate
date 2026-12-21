import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CRON_PATH, CRON_SCHEDULE, cronRequest } from './cronTrigger';
import { GET } from '@/app/api/alerts/cron/route';

const root = join(__dirname, '..', '..');
// wrangler.jsonc is JSONC: strip // comments before parsing.
const wrangler = JSON.parse(
  readFileSync(join(root, 'wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, ''),
);

describe('Workers Cron Trigger → /api/alerts/cron seam', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('wrangler.jsonc schedules the cron the worker entry serves', () => {
    expect(wrangler.triggers.crons).toEqual([CRON_SCHEDULE]);
    expect(wrangler.main).toBe('worker.ts');
    expect(readFileSync(join(root, 'worker.ts'), 'utf8')).toMatch(/scheduled\s*\(/);
  });

  it('builds a GET to the cron route on the site origin', () => {
    const req = cronRequest({ CRON_SECRET: 's3', NEXT_PUBLIC_SITE_URL: 'https://moneyrate.lol' });
    expect(req.method).toBe('GET');
    expect(new URL(req.url).pathname).toBe(CRON_PATH);
    expect(req.headers.get('authorization')).toBe('Bearer s3');
  });

  it('the route accepts the trigger request (passes auth) and rejects any other', async () => {
    vi.stubEnv('CRON_SECRET', 's3');
    vi.stubEnv('RESEND_API_KEY', '');
    // Past auth, no mail key → 503: proves the Bearer contract matches.
    expect((await GET(cronRequest({ CRON_SECRET: 's3' }))).status).toBe(503);
    expect((await GET(cronRequest({ CRON_SECRET: 'wrong' }))).status).toBe(401);
    expect((await GET(cronRequest({}))).status).toBe(401);
  });
});
