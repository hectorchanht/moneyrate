// @vitest-environment jsdom
// The /chart page, from ?q= to the drawn line, range presets and CSV export.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { cloneElement, type ReactElement } from 'react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ChartPage from './page';

// jsdom has no layout: give the chart a fixed size, everything else is real recharts.
vi.mock('recharts', async (load) => ({
  ...(await load<typeof import('recharts')>()),
  ResponsiveContainer: ({ children }: { children: ReactElement }) =>
    cloneElement(children as ReactElement<{ width: number; height: number }>, { width: 800, height: 400 }),
}));

const YEAR = 365 * 24 * 60 * 60;
const LAST = 1_700_000_000;
type Point = { date: string; timestamp: number; value: number };
// One point a year, oldest first, ending at LAST.
const yearly = (...values: number[]): Point[] =>
  values.map((value, i) => ({ date: `01/01/${2000 + i}`, timestamp: LAST - (values.length - 1 - i) * YEAR, value }));

// /api/currencyChart stub: data by pair; a missing pair answers 404.
const serve = (table: Record<string, Point[]>) => {
  const asked: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const q = new URL(url, 'http://localhost').searchParams.get('q')!;
    asked.push(q);
    return table[q] ? Response.json({ title: `title ${q}`, data: table[q] }) : new Response('{}', { status: 404 });
  }));
  return asked;
};

const open = (query: string) => {
  window.history.replaceState(null, '', `/chart${query}`);
  return render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false, dedupingInterval: 0 }}>
      <ChartPage />
    </SWRConfig>
  );
};
const heading = async () => (await screen.findByRole('heading')).textContent;
const dots = () => document.querySelectorAll('.recharts-line-dot').length;
const yTicks = () => [...document.querySelectorAll('.recharts-yAxis .recharts-cartesian-axis-tick-value')].map(t => t.textContent);
const bounds = () => ['Range start date', 'Range end date'].map(l => Number((screen.getByLabelText(l) as HTMLInputElement).value));

beforeEach(() => { vi.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('/chart', () => {
  it('asks for the pair in ?q= (any case) and draws every point', async () => {
    const asked = serve({ 'USD-CAD': yearly(1.2, 1.3, 1.4) });
    open('?q=usd-cad');
    expect(await heading()).toBe('USD → CAD');
    expect(asked).toEqual(['USD-CAD']);
    await waitFor(() => expect(dots()).toBe(3));
  });

  it('falls back to the reversed pair when the asked one has no data', async () => {
    const asked = serve({ 'BTC-USD': yearly(100, 200) });
    open('?q=USD-BTC');
    expect(await heading()).toBe('BTC → USD');
    expect(asked).toEqual(['USD-BTC', 'BTC-USD']);
    await waitFor(() => expect(dots()).toBe(2));
  });

  it('gives up with a message after trying both directions once', async () => {
    const asked = serve({});
    open('?q=AAA-BBB');
    expect(await screen.findByText(/^No data for/)).toBeTruthy();
    expect(asked).toEqual(['AAA-BBB', 'BBB-AAA']);
  });

  it('zooms to the last N years and back to all', async () => {
    serve({ 'USD-CAD': yearly(...Array.from({ length: 21 }, (_, i) => 1 + i / 100)) });
    open('?q=USD-CAD');
    await waitFor(() => expect(dots()).toBe(21));
    for (const [preset, years] of [['1Y', 1], ['5Y', 5], ['10Y', 10], ['All', 20]] as const) {
      fireEvent.click(screen.getByRole('button', { name: preset }));
      expect(bounds()).toEqual([LAST - years * YEAR, LAST]);
      expect(dots()).toBe(years + 1);
    }
  });

  it('a preset longer than the history stops at the first point', async () => {
    serve({ 'USD-CAD': yearly(1.2, 1.3, 1.4) });
    open('?q=USD-CAD');
    await waitFor(() => expect(dots()).toBe(3));
    fireEvent.click(screen.getByRole('button', { name: '10Y' }));
    expect(bounds()).toEqual([LAST - 2 * YEAR, LAST]);
  });

  it('the sliders trim the line on both sides', async () => {
    serve({ 'USD-CAD': yearly(1, 2, 3, 4, 5) });
    open('?q=USD-CAD');
    await waitFor(() => expect(dots()).toBe(5));
    fireEvent.change(screen.getByLabelText('Range start date'), { target: { value: String(LAST - 3 * YEAR) } });
    fireEvent.change(screen.getByLabelText('Range end date'), { target: { value: String(LAST - YEAR) } });
    expect(dots()).toBe(3);
  });

  it('labels the price axis in whole numbers from 10 up, with decimals below', async () => {
    serve({ 'USD-JPY': yearly(100.123, 150.456), 'EUR-CHF': yearly(0.91, 0.99) });
    open('?q=USD-JPY');
    await waitFor(() => expect(yTicks().length).toBeGreaterThan(1));
    expect(yTicks().every(t => /^\d+$/.test(t!))).toBe(true);
    cleanup();
    open('?q=EUR-CHF');
    await waitFor(() => expect(yTicks().length).toBeGreaterThan(1));
    expect(new Set(yTicks()).size).toBe(yTicks().length);
    expect(yTicks().every(t => t!.startsWith('0.') || t!.startsWith('1'))).toBe(true);
  });

  it('exports the whole history as CSV, not just the zoomed range', async () => {
    serve({ 'USD-CAD': yearly(1.2, 1.3, 1.4) });
    let csv: Blob | undefined;
    const revoke = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => { csv = b; return 'blob:x'; }, revokeObjectURL: revoke }));
    let filename = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { filename = this.download; });
    open('?q=USD-CAD');
    await waitFor(() => expect(dots()).toBe(3));
    fireEvent.click(screen.getByRole('button', { name: '1Y' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download CSV' }));
    const text = await new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.readAsText(csv!);
    });
    expect(text).toBe([
      'Date,Timestamp,Value',
      `01/01/2000,${LAST - 2 * YEAR},1.2`,
      `01/01/2001,${LAST - YEAR},1.3`,
      `01/01/2002,${LAST},1.4`,
    ].join('\n'));
    expect(filename).toBe('title USD-CAD.csv');
    expect(revoke).toHaveBeenCalledWith('blob:x');
  });

  // KNOWN BUG: scientificFormat rounds to 3 decimals before it checks for tiny
  // values, so the whole axis of IDR→USD or VND→USD reads "0".
  // `it.fails` turns red once this is fixed: change it to `it` then.
  it.fails('BUG: a pair worth less than 0.001 has a readable price axis', async () => {
    serve({ 'IDR-USD': yearly(0.0000612, 0.0000655, 0.0000698) });
    open('?q=IDR-USD');
    await waitFor(() => expect(dots()).toBe(3));
    expect(yTicks().filter(t => t === '0')).toEqual([]);
  });

  // KNOWN BUG: without ?q= nothing is fetched and the skeleton never ends.
  it.fails('BUG: /chart without a pair says so instead of loading forever', async () => {
    serve({});
    const { container } = open('');
    await new Promise(r => setTimeout(r, 100));
    expect(container.querySelector('.skeleton')).toBeNull();
  });
});
