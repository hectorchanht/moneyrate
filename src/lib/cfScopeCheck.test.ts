import { describe, expect, it } from 'vitest';
import { preflight, SECRETS } from '../../scripts/cf-scope-check.mjs';

type Reply = { success: boolean; status: number; result?: unknown; errors?: { code: number }[] };
const cf = (over: (path: string) => Reply | undefined = () => undefined) => async (path: string): Promise<Reply> =>
  over(path) ??
  (path.includes('/secrets')
    ? { success: true, status: 200, result: SECRETS.map((name: string) => ({ name })) }
    : path.startsWith('/zones?')
      ? { success: true, status: 200, result: [{ id: 'z', permissions: [] }] }
      : { success: true, status: 200, result: [] });

describe('cutover preflight', () => {
  it('is ready only when worker, secrets, zones and Worker Routes are all there', async () => {
    expect((await preflight({ get: cf(), account: 'a' })).missing).toEqual([]);
  });
  it('names each runtime secret the Worker lacks', async () => {
    const get = cf((p) => (p.includes('/secrets') ? { success: true, status: 200, result: [{ name: 'RESEND_API_KEY' }] } : undefined));
    expect((await preflight({ get, account: 'a' })).missing).toEqual(SECRETS.slice(1).map((s: string) => `secret ${s}`));
  });
  it('fails when a zone is invisible or refused, or its Worker Routes are', async () => {
    const zone = (reply: Reply) => cf((p) => (p === '/zones?name=dawnstudio.app' ? reply : undefined));
    expect((await preflight({ get: zone({ success: true, status: 200, result: [] }), account: 'a' })).missing).toEqual(['zone dawnstudio.app']);
    expect((await preflight({ get: zone({ success: false, status: 403, errors: [{ code: 9109 }] }), account: 'a' })).missing).toEqual(['zone dawnstudio.app readable']);
    const noRoutes = cf((p) => (p.endsWith('/workers/routes') ? { success: false, status: 403 } : undefined));
    expect((await preflight({ get: noRoutes, account: 'a' })).missing).toEqual([
      'worker routes on moneyrate.lol readable',
      'worker routes on dawnstudio.app readable',
    ]);
  });
});
