// The Workers Cron Trigger → Next route bridge (Vercel exit, R4 2026-12-21).
// worker.ts builds this request on `scheduled` and hands it to the OpenNext
// handler; src/app/api/alerts/cron/route.ts checks the same Bearer contract
// Vercel Cron used. cronTrigger.test.ts holds both ends together.
export const CRON_PATH = '/api/alerts/cron';
export const CRON_SCHEDULE = '0 12 * * *'; // was vercel.json `crons`; wrangler.jsonc `triggers.crons`

export type CronEnv = { CRON_SECRET?: string; NEXT_PUBLIC_SITE_URL?: string };

export function cronRequest(env: CronEnv): Request {
  const origin = env.NEXT_PUBLIC_SITE_URL || 'https://moneyrate.lol';
  return new Request(new URL(CRON_PATH, origin), {
    method: 'GET',
    headers: { authorization: `Bearer ${env.CRON_SECRET ?? ''}` },
  });
}
