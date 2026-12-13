import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

const chartResult = (close: number[], timestamp: number[]) => ({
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
  afterEach(() => vi.unstubAllGlobals());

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
});
