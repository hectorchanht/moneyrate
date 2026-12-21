import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as convertRoute } from './convert/route';
import { GET as chartRoute } from './currencyChart/route';
import { __resetRateLimits } from '@/lib/rateLimit';
import { MoneyRate } from '../../../sdk/js/src/index';

// The published SDK against the real routes: the SDK's own tests use
// hand-written bodies, so a renamed response field would break every SDK user
// with both suites green.

const upstream = vi.fn<(url: string) => Response>();

beforeEach(() => {
  __resetRateLimits();
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    if (url.origin !== 'https://sdk.test') return upstream(input);
    const request = new Request(url, init);
    return url.pathname === '/api/convert' ? convertRoute(request) : chartRoute(request);
  });
  upstream.mockImplementation((url) => {
    if (url.includes('/v2/rates?base=USD')) {
      return Response.json([{ date: '2026-12-18', base: 'USD', quote: 'EUR', rate: 0.9 }]);
    }
    if (url.includes('/chart/USDEUR=X')) {
      return Response.json({
        chart: { result: [{ timestamp: [1704067200, 1706745600, 1709251200], indicators: { quote: [{ close: [0.9, null, 0.88] }] } }] },
      });
    }
    return new Response('{}', { status: 404 });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  upstream.mockReset();
  __resetRateLimits();
});

const api = new MoneyRate({ baseUrl: 'https://sdk.test/' });

describe('moneyrate-api SDK against the live routes', () => {
  it('convert() gets every field its type promises', async () => {
    const r = await api.convert({ from: 'usd', to: 'eur', amount: 100 });
    expect(r).toMatchObject({ from: 'USD', to: 'EUR', amount: 100, rate: 0.9, result: 90, rateDate: '2026-12-18', tier: 'free' });
    expect(Number.isNaN(Date.parse(r.timestamp))).toBe(false);
  });

  it('chart() summarises the route\'s series', async () => {
    expect(await api.chart('usd-eur')).toEqual({
      title: '1 USD = ? EUR',
      points: 2,
      first: { date: '01/01/2024', value: 0.9 },
      last: { date: '01/03/2024', value: 0.88 },
      min: 0.88,
      max: 0.9,
    });
  });

  it('surfaces the route\'s own reason and status', async () => {
    await expect(api.convert({ from: 'USD', to: 'ZZZ' })).rejects.toMatchObject({ name: 'MoneyRateError', status: 404, message: 'No rate available for USD→ZZZ.' });
    await expect(api.convert({ from: 'USD', to: 'EUR', amount: -1 })).rejects.toMatchObject({ status: 400 });
    await expect(api.chart('nonsense')).rejects.toMatchObject({ status: 400 });
  });

  it('reports a non-JSON error page as an error, not a crash', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>Bad gateway</html>', { status: 502 }));
    await expect(api.convert({ from: 'USD', to: 'EUR' })).rejects.toMatchObject({ name: 'MoneyRateError', status: 502 });
  });
});
