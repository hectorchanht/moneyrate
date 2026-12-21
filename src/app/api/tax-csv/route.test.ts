import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';
import { TAXCSV_DAILY_LIMIT, __resetRateLimits } from '@/lib/rateLimit';

const KEY = 'TEST-UNLOCK-CODE-XYZ';
const at = (iso: string) => Date.parse(iso) / 1000;
const get = (qs: string) =>
  GET(new Request(`http://localhost/api/tax-csv${qs}`, { headers: { 'x-forwarded-for': '1.2.3.4' } }));

// Yahoo chart payload for EURUSD=X only; every other ticker has no data.
const yahoo = (points: [string, number | null][]) =>
  vi.fn(async (url: unknown) => ({
    ok: true,
    json: async () =>
      String(url).includes('/EURUSD=X?')
        ? {
            chart: {
              result: [
                {
                  timestamp: points.map(([d]) => at(d)),
                  indicators: { quote: [{ close: points.map(([, c]) => c) }] },
                },
              ],
            },
          }
        : { chart: { result: null } },
  }));

const column = (csv: string, name: string) => {
  const rows = csv.trim().split('\n').map((r) => r.split(','));
  const i = rows[0].indexOf(name);
  return Object.fromEntries(rows.slice(1).map((r) => [r[0], r[i]]));
};

describe('GET /api/tax-csv', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-15T00:00:00Z') });
    vi.stubEnv('TESTER_UNLOCK_CODE', KEY);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    __resetRateLimits();
  });

  it.each(['?base=US', '?base=U$D', '?year=2019', '?year=2027'])('rejects %s without fetching', async (qs) => {
    const fetchMock = yahoo([]);
    vi.stubGlobal('fetch', fetchMock);
    expect((await get(qs)).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('averages inverted daily closes per UTC month and over all days of the year', async () => {
    vi.stubGlobal(
      'fetch',
      yahoo([
        ['2026-01-01T00:00:00Z', 1.25], // 0.8
        ['2026-01-31T23:59:59Z', 1], // 1.0, still January in UTC
        ['2026-02-01T00:00:00Z', 2], // 0.5
        ['2026-02-02T00:00:00Z', null],
        ['2026-02-03T00:00:00Z', 0],
      ])
    );
    const res = await get('?base=usd');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toMatch(/text\/csv/);
    expect(res.headers.get('Content-Disposition')).toContain('moneyrate-usd-2026.csv');
    const csv = await res.text();
    const eur = column(csv, 'EUR');
    expect(Object.keys(eur)).toHaveLength(13);
    expect(eur['2026-01']).toBe('0.900000');
    expect(eur['2026-02']).toBe('0.500000');
    expect(eur['2026-03']).toBe('');
    // Mean of the three days, not of the two monthly means.
    expect(eur['Annual average']).toBe('0.766667');
    expect(column(csv, 'GBP')['Annual average']).toBe('');
  });

  it('leaves the base currency out of its own columns', async () => {
    vi.stubGlobal('fetch', yahoo([]));
    const header = (await (await get('?base=EUR')).text()).split('\n')[0].split(',');
    expect(header).not.toContain('EUR');
    expect(header).toHaveLength(24);
  });

  it('keeps past years behind Pro and spends no upstream fetch on refusal', async () => {
    const fetchMock = yahoo([]);
    vi.stubGlobal('fetch', fetchMock);
    const res = await get('?year=2025');
    expect(res.status).toBe(402);
    expect((await res.json()).upgrade).toContain('#pro');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('serves a past year to a tester key, labelled tester and cached for good', async () => {
    const fetchMock = yahoo([['2025-01-01T00:00:00Z', 1.25]]);
    vi.stubGlobal('fetch', fetchMock);
    const res = await get(`?year=2025&key=${KEY}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Tier')).toBe('tester');
    expect(res.headers.get('Cache-Control')).toContain('immutable');
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(Number(url.searchParams.get('period1'))).toBe(at('2025-01-01T00:00:00Z'));
    expect(Number(url.searchParams.get('period2'))).toBe(at('2026-01-01T00:00:00Z'));
  });

  it('does not cache the current year for good', async () => {
    vi.stubGlobal('fetch', yahoo([]));
    expect((await get('')).headers.get('Cache-Control')).not.toContain('immutable');
  });

  it('answers 429 once the daily budget is spent', async () => {
    vi.stubGlobal('fetch', yahoo([]));
    for (let i = 0; i < TAXCSV_DAILY_LIMIT; i++) expect((await get('')).status).toBe(200);
    expect((await get('')).status).toBe(429);
  });

  // KNOWN BUG: dailyCloses swallows upstream failures, so a Yahoo outage
  // yields a blank past-year CSV with a one-year immutable cache header.
  // `it.fails` turns red once the route is fixed: change it to `it` then.
  it.fails('BUG: a past-year CSV built during an outage is not cached for good', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down'); }));
    const res = await get(`?year=2025&key=${KEY}`);
    expect(res.headers.get('Cache-Control') ?? '').not.toContain('immutable');
  });
});
