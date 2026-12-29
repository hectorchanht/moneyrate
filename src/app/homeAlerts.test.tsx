// @vitest-environment jsdom
// The homepage's rate-alert evaluation, shared-link loading and last-good cache.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'jotai';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import IntlProvider from '@/components/IntlProvider';
import type { RateAlert } from '@/lib/types';
import Home from './page';

// Each test draws the whole page: the 5s default is too tight on a busy machine.
vi.setConfig({ testTimeout: 20_000 });
vi.mock('next/image', () => ({ default: () => null }));

const YESTERDAY = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
const TODAY = new Date().toISOString().slice(0, 10);

type Tables = { latest?: Record<string, number>; yesterday?: Record<string, number>; dated?: Record<string, number>; convert?: number };
const notified = vi.fn();

// Frankfurter answers for a USD base; the mirrors are down; /api/convert is ours.
const serve = ({ latest, yesterday, dated, convert }: Tables) => {
  const fetchMock = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://localhost');
    if (url.pathname === '/api/convert') {
      return convert === undefined ? new Response('{}', { status: 404 }) : Response.json({ rate: convert });
    }
    if (url.hostname !== 'api.frankfurter.dev' || !latest) return new Response('', { status: 503 });
    if (url.pathname === '/v2/currencies') {
      return Response.json([{ iso_code: 'USD', name: 'US Dollar' }, { iso_code: 'EUR', name: 'Euro' }, { iso_code: 'JPY', name: 'Yen' }]);
    }
    if (url.searchParams.get('base') !== 'USD') return new Response('', { status: 503 });
    const date = url.searchParams.get('date');
    const table = !date ? latest : date === YESTERDAY ? yesterday : dated;
    if (!table) return new Response('', { status: 503 });
    return Response.json(Object.entries({ USD: 1, ...table }).map(([quote, rate]) => ({ date: date ?? TODAY, base: 'USD', quote, rate })));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

const alert = (over: Partial<RateAlert>): RateAlert => ({
  id: 'a1', from: 'usd', to: 'jpy', target: 160, direction: 'above', kind: 'target', triggered: false, createdAt: 1, ...over,
});
const setAlerts = (...list: Partial<RateAlert>[]) =>
  localStorage.setItem('rateAlerts', JSON.stringify(list.map((a, i) => alert({ id: `a${i}`, ...a }))));
const triggered = () => (JSON.parse(localStorage.getItem('rateAlerts')!) as RateAlert[]).map(a => a.triggered);

const open = () => render(
  <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false, dedupingInterval: 0 }}>
    <Provider><IntlProvider><Home /></IntlProvider></Provider>
  </SWRConfig>
);
// The table has arrived and every pending effect has had time to settle.
const settled = async () => {
  await waitFor(() => expect(localStorage.getItem('lastGood:rates:usd')).not.toBeNull());
  await new Promise(r => setTimeout(r, 100));
};

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  localStorage.setItem('tourSeen', 'true');
  localStorage.setItem('language', '"en"');
  localStorage.setItem('baseCur', '"usd"');
  localStorage.setItem('currency2Display', '["usd","eur","jpy"]');
  vi.spyOn(console, 'log').mockImplementation(() => {});
  Element.prototype.scrollTo ??= () => {};
  window.HTMLElement.prototype.scrollTo ??= () => {};
  notified.mockClear();
  vi.stubGlobal('Notification', Object.assign(function (title: string, o: { body: string }) { notified(title, o.body); }, { permission: 'granted' }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('rate alerts on the homepage', () => {
  it('fires once at the target, notifies, and leaves an unmet alert armed', async () => {
    serve({ latest: { EUR: 0.9, JPY: 160 } });
    setAlerts({ target: 160 }, { to: 'eur', target: 0.95 }, { to: 'eur', target: 0.9, direction: 'below' });
    open();
    await waitFor(() => expect(triggered()).toEqual([true, false, true]));
    await settled();
    expect(notified).toHaveBeenCalledTimes(1);
    expect(notified.mock.calls[0][1]).toBe('1 USD = 160 JPY (≥ 160)');
  });

  it('the banner names the alert, and dismissing it neither re-arms nor re-fires', async () => {
    serve({ latest: { EUR: 0.9, JPY: 160 } });
    setAlerts({ target: 160 });
    open();
    const banner = () => document.querySelector<HTMLElement>('.alert-success[role="status"]');
    await waitFor(() => expect(banner()?.textContent).toContain('1 USD ≥ 160 JPY'));
    fireEvent.click(within(banner()!).getByRole('button', { name: 'Dismiss' }));
    expect(banner()).toBeNull();
    await settled();
    expect(banner()).toBeNull();
    expect(triggered()).toEqual([true]);
    expect(notified).toHaveBeenCalledTimes(1);
  });

  it('does not fire an alert again after it has triggered', async () => {
    serve({ latest: { EUR: 0.9, JPY: 170 } });
    setAlerts({ triggered: true });
    open();
    await settled();
    expect(notified).not.toHaveBeenCalled();
  });

  it('asks /api/convert when the alert is not on the current base', async () => {
    const fetchMock = serve({ latest: { EUR: 0.9, JPY: 150 }, convert: 171 });
    setAlerts({ from: 'eur', target: 170 });
    open();
    await waitFor(() => expect(triggered()).toEqual([true]));
    expect(fetchMock.mock.calls.map(c => c[0])).toContain('/api/convert?from=eur&to=jpy&amount=1');
  });

  it('stays armed when the cross rate is unavailable', async () => {
    serve({ latest: { EUR: 0.9, JPY: 150 } });
    setAlerts({ from: 'eur', target: 0.001 });
    open();
    await settled();
    expect(triggered()).toEqual([false]);
  });

  it('fires % alerts on the 24h move, in the chosen direction only', async () => {
    serve({ latest: { EUR: 0.9, JPY: 145.5 }, yesterday: { EUR: 0.9, JPY: 150 } }); // JPY -3%
    setAlerts(
      { kind: 'pct', target: 2, direction: 'below' },
      { kind: 'pct', target: 2, direction: 'above' },
      { kind: 'pct', target: 4, direction: 'below' },
    );
    open();
    await waitFor(() => expect(triggered()).toEqual([true, false, false]));
    expect(notified.mock.calls[0][1]).toBe('USD→JPY moved -3.00% in 24h (↘ ≤2%)');
  });

  it('keeps a % alert armed when yesterday\'s rates are missing', async () => {
    serve({ latest: { EUR: 0.9, JPY: 145.5 } });
    setAlerts({ kind: 'pct', target: 0.001, direction: 'below' });
    open();
    await settled();
    expect(triggered()).toEqual([false]);
  });

  // `it.fails` turns red once this is fixed: change it to `it` then.
  it.fails('BUG: viewing an old date does not fire an alert on that day\'s rate', async () => {
    const fetchMock = serve({ latest: { EUR: 0.9, JPY: 150 }, dated: { EUR: 0.9, JPY: 161 } });
    localStorage.setItem('showDatePicker', 'true');
    setAlerts({ target: 160 });
    open();
    await settled();
    fireEvent.change(document.querySelector('input[type="date"]')!, { target: { value: '2024-07-10' } });
    await waitFor(() => expect(fetchMock.mock.calls.some(c => c[0].includes('date=2024-07-10'))).toBe(true));
    await new Promise(r => setTimeout(r, 200));
    expect(triggered()).toEqual([false]);
  });
});

describe('homepage state', () => {
  it('a shared link overrides the saved base, amount and list', async () => {
    window.history.replaceState(null, '', '/?base=USD&amount=250&show=usd,%20EUR,');
    localStorage.setItem('baseCur', '"jpy"');
    serve({ latest: { EUR: 0.9, JPY: 150 } });
    open();
    expect(await screen.findByText('225.00')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('baseCur')!)).toBe('usd');
    expect(JSON.parse(localStorage.getItem('currency2Display')!)).toEqual(['usd', 'eur']);
  });

  it('shows the last-good table when every source is down', async () => {
    localStorage.setItem('currencyValue', '100');
    localStorage.setItem('lastGood:rates:usd', JSON.stringify({ source: 'frankfurter', data: { date: '2026-12-01', usd: { usd: 1, eur: 0.5 } } }));
    serve({});
    open();
    expect(await screen.findByText('50.00')).toBeTruthy();
  });

  it('shows an error with Retry when every source is down and nothing is cached', async () => {
    serve({});
    open();
    expect(await screen.findByText(/Error fetching data/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  // `it.fails` turns red once this is fixed: change it to `it` then.
  // keepPreviousData still holds the old base's table when the effect runs.
  it.fails('BUG: switching base during an outage keeps that base\'s last-good table', async () => {
    const good = JSON.stringify({ source: 'frankfurter', data: { date: '2026-12-01', eur: { eur: 1, usd: 1.1 } } });
    localStorage.setItem('lastGood:rates:eur', good);
    serve({ latest: { EUR: 0.9, JPY: 150 } }); // only the USD base answers
    open();
    fireEvent.click(await screen.findByText('90.00'));
    await waitFor(() => expect(localStorage.getItem('baseCur')).toBe('"eur"'));
    await new Promise(r => setTimeout(r, 100));
    expect(localStorage.getItem('lastGood:rates:eur')).toBe(good);
  });
});
