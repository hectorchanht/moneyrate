import { describe, expect, it } from 'vitest';
import { preflight, SECRETS } from '../../scripts/cf-scope-check.mjs';

type Reply = { success: boolean; status: number; result?: unknown; errors?: { code: number }[] };
const cf = (over: (path: string) => Reply | undefined = () => undefined) => async (path: string): Promise<Reply> =>
  over(path) ??
  (path.includes('/secrets')
    ? { success: true, status: 200, result: SECRETS.map((name: string) => ({ name })) }
    : path.startsWith('/zones?')
      ? { success: true, status: 200, result: [{ id: 'z', permissions: ['#dns_records:edit'] }] }
      : { success: true, status: 200, result: [] });

describe('cutover preflight', () => {
  it('is ready only when worker, secrets, zones and DNS edit are all there', async () => {
    expect((await preflight({ get: cf(), account: 'a' })).missing).toEqual([]);
  });
  it('names each runtime secret the Worker lacks', async () => {
    const get = cf((p) => (p.includes('/secrets') ? { success: true, status: 200, result: [{ name: 'CRON_SECRET' }] } : undefined));
    expect((await preflight({ get, account: 'a' })).missing).toEqual(SECRETS.slice(1).map((s: string) => `secret ${s}`));
  });
  it('fails when a zone is invisible, refused or read-only', async () => {
    const zone = (reply: Reply) => cf((p) => (p === '/zones?name=dawnstudio.app' ? reply : undefined));
    expect((await preflight({ get: zone({ success: true, status: 200, result: [] }), account: 'a' })).missing).toEqual(['zone dawnstudio.app']);
    expect((await preflight({ get: zone({ success: false, status: 403, errors: [{ code: 9109 }] }), account: 'a' })).missing).toEqual(['zone dawnstudio.app readable']);
    expect((await preflight({ get: zone({ success: true, status: 200, result: [{ id: 'z', permissions: [] }] }), account: 'a' })).missing).toEqual(['dns_records:edit dawnstudio.app']);
  });
});
