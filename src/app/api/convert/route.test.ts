import { describe, expect, it, vi, afterEach } from 'vitest';
import { GET } from './route';
import { __resetRateLimits } from '@/lib/rateLimit';

// Mock upstream: fawazahmed0 currency-api shape for base=usd.
const usdTable = () => ({
  date: '2026-10-08',
  usd: { hkd: 7.8, eur: 0.92 },
});

const req = (qs: string, ip = '1.2.3.4') =>
  new Request(`http://localhost/api/convert${qs}`, {
    headers: { 'x-forwarded-for': ip },
  });

describe('GET /api/convert', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    __resetRateLimits();
  });

  it('returns 400 when from/to are missing', async () => {
    const res = await GET(req('?amount=1'));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/currency codes/i);
  });

  it('returns 400 when from === to', async () => {
    const res = await GET(req('?from=USD&to=usd'));
    expect(res.status).toBe(400);
  });

  it('returns 400 on a bad amount', async () => {
    const res = await GET(req('?from=USD&to=HKD&amount=-5'));
    expect(res.status).toBe(400);
  });

  it('converts and returns the documented shape', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => usdTable() }))
    );
    const res = await GET(req('?from=USD&to=HKD&amount=2'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ from: 'USD', to: 'HKD', amount: 2, rate: 7.8, result: 15.6, tier: 'free' });
    expect(res.headers.get('X-RateLimit-Limit')).toBe('1000');
    expect(res.headers.get('X-Tier')).toBe('free');
  });

  it('uses Frankfurter as the primary source and reports source=frankfurter', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown) =>
        String(url).includes('frankfurter.dev')
          ? { ok: true, json: async () => ({ date: '2026-11-16', base: 'USD', quote: 'HKD', rate: 7.85 }) }
          : { ok: true, json: async () => usdTable() }
      )
    );
    const res = await GET(req('?from=USD&to=HKD&amount=2'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      from: 'USD',
      to: 'HKD',
      amount: 2,
      rate: 7.85,
      result: 15.7,
      rateDate: '2026-11-16',
      source: 'frankfurter',
      tier: 'free',
    });
  });

  it('serves pairs from the cached Frankfurter table without a per-pair call', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown) => {
        calls.push(String(url));
        if (String(url).includes('/v2/rates?base=USD')) {
          return {
            ok: true,
            json: async () => [
              { date: '2026-11-16', base: 'USD', quote: 'EUR', rate: 0.90465 },
              { date: '2026-11-16', base: 'USD', quote: 'THB', rate: 33.889 },
            ],
          };
        }
        throw new Error('per-pair / fallback upstreams must not be called');
      })
    );
    const res = await GET(req('?from=EUR&to=THB&amount=2'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      from: 'EUR',
      to: 'THB',
      amount: 2,
      rate: 37.461,
      result: 74.922,
      rateDate: '2026-11-16',
      source: 'frankfurter',
      tier: 'free',
    });
    expect(calls).toEqual([expect.stringContaining('/v2/rates?base=USD')]);
    expect(res.headers.get('Cache-Control')).toContain('s-maxage=3600');
  });

  it('falls back to currency-api when Frankfurter fails, reporting source=currency-api', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown) =>
        String(url).includes('frankfurter.dev')
          ? { ok: false, json: async () => ({}) }
          : { ok: true, json: async () => usdTable() }
      )
    );
    const res = await GET(req('?from=USD&to=HKD&amount=2'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ rate: 7.8, result: 15.6, source: 'currency-api' });
  });

  it('returns 404 for an unknown pair', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => usdTable() }))
    );
    const res = await GET(req('?from=USD&to=ZZZ'));
    expect(res.status).toBe(404);
  });

  it('429s after the free daily limit for one IP', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => usdTable() }))
    );
    const ip = '9.9.9.9';
    let last: Response | null = null;
    for (let i = 0; i < 1001; i++) last = await GET(req('?from=USD&to=HKD', ip));
    expect(last!.status).toBe(429);
    expect((await last!.json()).error).toMatch(/daily limit reached/i);
    // A different IP is unaffected.
    const other = await GET(req('?from=USD&to=HKD', '8.8.8.8'));
    expect(other.status).toBe(200);
  });

  it('uses the second mirror when Frankfurter and the first mirror are down', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls.push(new URL(url).hostname);
      if (url.includes('cdn.jsdelivr.net')) return Response.json(usdTable());
      if (url.includes('pages.dev')) return new Response('', { status: 500 });
      throw new Error('ENOTFOUND');
    }));
    const res = await GET(req('?from=USD&to=HKD'));
    expect(await res.json()).toMatchObject({ rate: 7.8, rateDate: '2026-10-08', source: 'currency-api' });
    expect(calls).toEqual(['api.frankfurter.dev', 'api.frankfurter.dev', 'latest.currency-api.pages.dev', 'cdn.jsdelivr.net']);
  });

  it('answers an uncached 404 when every upstream is down', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    const res = await GET(req('?from=USD&to=HKD'));
    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBeNull();
  });

  it('answers 502 rather than a null result when the product overflows', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url.includes('frankfurter.dev') ? new Response('', { status: 503 }) : Response.json({ date: '2026-10-08', usd: { zzz: 1e300 } })));
    expect((await GET(req('?from=USD&to=ZZZ&amount=1e15'))).status).toBe(502);
  });

  it('rejects amounts above the cap', async () => {
    expect((await GET(req('?from=USD&to=HKD&amount=1.1e15'))).status).toBe(400);
  });

  // KNOWN BUG: parseFloat stops at the comma, so amount=1,000 answers 200 for 1.
  // `it.fails` turns red once this is fixed: change it to `it` then.
  it.fails('BUG: amount=1,000 is not converted as 1', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(usdTable())));
    const res = await GET(req('?from=USD&to=HKD&amount=1,000'));
    if (res.status === 200) expect((await res.json()).amount).toBe(1000);
    else expect(res.status).toBe(400);
  });
});
