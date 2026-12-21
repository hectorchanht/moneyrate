import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as convert } from '../convert/route';
import { __resetRateLimits } from '@/lib/rateLimit';
import { GET } from './route';

const chartResult = (close: (number | null)[], timestamp: number[]) => ({
  chart: { result: [{ timestamp, indicators: { quote: [{ close }] } }] },
});

const req = (q?: string) =>
  new Request(`http://localhost/api/currencyChart${q === undefined ? '' : `?q=${q}`}`);

// Mock fetch to return a body based on which Yahoo ticker shape is requested.
const mockFetchByTicker = (bodies: Record<string, unknown>) =>
  vi.fn(async (url: string) => {
    const match = Object.keys(bodies).find((t) => url.includes(`/chart/${t}?`));
    return { ok: true, status: 200, json: async () => (match ? bodies[match] : {}) };
  });

describe('GET /api/currencyChart', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    __resetRateLimits();
  });

  it('returns 400 when q is missing', async () => {
    const res = await GET(req());
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/provide a query parameter/i);
  });

  it('returns 400 on a malformed q (no dash)', async () => {
    const res = await GET(req('USD'));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/invalid 'q' format/i);
  });

  it('maps fiat data and sets a cache header', async () => {
    vi.stubGlobal('fetch', mockFetchByTicker({ 'USDCAD=X': chartResult([10, 20], [1, 2]) }));

    const res = await GET(req('USD-CAD'));
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toContain('max-age=3600');

    const body = await res.json();
    expect(body.title).toBe('1 USD = ? CAD');
    expect(body.data).toEqual([
      { date: '01/01/1970', value: 10, timestamp: 1 },
      { date: '01/01/1970', value: 20, timestamp: 2 },
    ]);
  });

  // Seam: the date label is the UTC day whatever the host TZ. 86399 = 1970-01-01
  // 23:59:59 UTC (01/01 in PST, 02/01 in Tokyo if formatted in local time).
  it('labels dates by UTC day, independent of host timezone', async () => {
    vi.stubGlobal('fetch', mockFetchByTicker({ 'USDCAD=X': chartResult([1, 2], [0, 86399]) }));
    const body = await (await GET(req('USD-CAD'))).json();
    expect(body.data.map((d: { date: string }) => d.date)).toEqual(['01/01/1970', '01/01/1970']);
  });

  // Same seam, but it switches the zone in-process (west, east, UTC), so it
  // bites on any machine — including a UTC laptop or runner — not only where
  // CI's TZ happens to be off-UTC.
  it.each(['America/Edmonton', 'Asia/Hong_Kong', 'UTC'])(
    'labels bars by UTC date whatever the host timezone (%s)',
    async (zone) => {
      const prevTZ = process.env.TZ;
      process.env.TZ = zone;
      try {
        // 2024-03-01T00:00:00Z — a Yahoo monthly bar boundary.
        vi.stubGlobal('fetch', mockFetchByTicker({ 'USDCAD=X': chartResult([1], [1709251200]) }));
        const body = await (await GET(req('USD-CAD'))).json();
        expect(body.data[0].date).toBe('01/03/2024');
      } finally {
        if (prevTZ === undefined) delete process.env.TZ;
        else process.env.TZ = prevTZ;
      }
    },
  );

  it('inverts values when only the flipped crypto pair resolves', async () => {
    vi.stubGlobal('fetch', mockFetchByTicker({ 'CAD-USD': chartResult([4], [1]) }));

    const res = await GET(req('USD-CAD'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data[0].value).toBeCloseTo(0.25);
  });

  it('returns 404 when no ticker shape has data', async () => {
    vi.stubGlobal('fetch', mockFetchByTicker({}));

    const res = await GET(req('ABC-XYZ'));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toMatch(/no chart data available/i);
  });

  it('drops months without a close, also when the pair is flipped', async () => {
    vi.stubGlobal('fetch', mockFetchByTicker({ 'CAD-USD': chartResult([4, null, 0, 5], [1, 2, 3, 4]) }));
    const body = await (await GET(req('USD-CAD'))).json();
    expect(body.data.map((d: { timestamp: number; value: number }) => [d.timestamp, d.value])).toEqual([[1, 0.25], [4, 0.2]]);
  });

  it('answers an uncached 404 when every close is empty', async () => {
    vi.stubGlobal('fetch', mockFetchByTicker({ 'USDCAD=X': chartResult([null, null], [1, 2]) }));
    const res = await GET(req('USD-CAD'));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toMatch(/only empty points/i);
    expect(res.headers.get('Cache-Control')).toBeNull();
  });

  it('answers 404, not 500, when Yahoo is unreachable or sends HTML', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockRejectedValueOnce(new Error('ECONNRESET'))
      .mockImplementation(async () => new Response('<html>')));
    expect((await GET(req('USD-CAD'))).status).toBe(404);
  });

  it('stops calling Yahoo after 300 charts a day from one IP', async () => {
    const yahoo = mockFetchByTicker({ 'USDCAD=X': chartResult([1], [1]) });
    vi.stubGlobal('fetch', yahoo);
    for (let i = 0; i < 300; i++) expect((await GET(req('USD-CAD'))).status).toBe(200);
    const res = await GET(req('USD-CAD'));
    expect(res.status).toBe(429);
    expect(res.headers.get('X-RateLimit-Remaining')).toBe('0');
    expect(yahoo).toHaveBeenCalledTimes(300);
  });

  // KNOWN BUG: this route and /api/convert both count under the bare IP (every
  // other route prefixes its key), so 300 conversions block all charts.
  // `it.fails` turns red once this is fixed: change it to `it` then.
  it.fails('BUG: conversions do not use up the chart budget', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(
      url.includes('/chart/') ? chartResult([1], [1]) : { date: '2026-01-01', base: 'USD', quote: 'CAD', rate: 1.4 })));
    for (let i = 0; i < 300; i++) {
      const res = await convert(new Request('http://localhost/api/convert?from=USD&to=CAD'));
      if (res.status !== 200) return; // not this bug: let `it.fails` go red
    }
    expect((await GET(req('USD-CAD'))).status).toBe(200);
  });
});
