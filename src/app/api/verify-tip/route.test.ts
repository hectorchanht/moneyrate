import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';
import { __resetRateLimits } from '@/lib/rateLimit';

const post = (body: string) =>
  POST(
    new Request('http://localhost/api/verify-tip', {
      method: 'POST',
      headers: { 'x-forwarded-for': '1.2.3.4' },
      body,
    })
  );
const withKey = (licenseKey: string) => post(JSON.stringify({ licenseKey }));
const gumroad = (payload: unknown) => {
  const mock = vi.fn(async (_url: unknown, _init?: RequestInit) => ({ json: async () => payload }));
  vi.stubGlobal('fetch', mock);
  return mock;
};

describe('POST /api/verify-tip', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    __resetRateLimits();
  });

  it.each(['{oops', '{}', '{"licenseKey":"  "}', JSON.stringify({ licenseKey: 'x'.repeat(201) })])(
    'rejects an unusable body without calling Gumroad (%#)',
    async (body) => {
      const mock = gumroad({ success: true });
      const res = await post(body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ ok: false });
      expect(mock).not.toHaveBeenCalled();
    }
  );

  it('accepts a genuine tip key, checked against the tip product', async () => {
    const mock = gumroad({ success: true, purchase: { refunded: false, chargebacked: false } });
    expect(await (await withKey(' GOOD ')).json()).toEqual({ ok: true });
    const sent = mock.mock.calls[0][1]?.body as URLSearchParams;
    expect(sent.get('product_permalink')).toBe('moneyrate-tip');
    expect(sent.get('license_key')).toBe('GOOD');
  });

  it.each([
    ['unknown', { success: false }],
    ['refunded', { success: true, purchase: { refunded: true } }],
    ['charged back', { success: true, purchase: { chargebacked: true } }],
  ])('refuses a key that is %s', async (_name, payload) => {
    gumroad(payload);
    expect(await (await withKey('K')).json()).toEqual({ ok: false });
  });

  it('fails closed when Gumroad is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down'); }));
    expect(await (await withKey('K')).json()).toEqual({ ok: false });
  });

  it('stops guessing after 20 attempts a day', async () => {
    const mock = gumroad({ success: false });
    for (let i = 0; i < 20; i++) expect((await withKey(`K${i}`)).status).toBe(200);
    expect((await withKey('K21')).status).toBe(429);
    expect(mock).toHaveBeenCalledTimes(20);
  });
});
