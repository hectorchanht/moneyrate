// @vitest-environment jsdom
// What the visitor can do on the homepage: change base, amount, date, order; share.
import { cleanup, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'jotai';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import IntlProvider from '@/components/IntlProvider';
import { shareRateCard } from '@/lib/shareCard';
import Home from './page';

// Each test draws the whole page: the 5s default is too tight on a busy machine.
vi.setConfig({ testTimeout: 20_000 });
vi.mock('next/image', () => ({ default: () => null }));
vi.mock('@/lib/shareCard', () => ({ shareRateCard: vi.fn(async () => 'shared') }));

const TODAY = new Date().toISOString().slice(0, 10);
const OLD = '2024-07-10';
const LATEST: Record<string, Record<string, number>> = {
  USD: { EUR: 0.9, JPY: 150, CAD: 1.4 },
  EUR: { USD: 1.1, JPY: 165, CAD: 1.5 },
};

// Frankfurter, with one old date; the mirrors are down.
const serve = (tables = LATEST) => {
  const fetchMock = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://localhost');
    if (url.hostname !== 'api.frankfurter.dev') return new Response('', { status: 503 });
    if (url.pathname === '/v2/currencies') {
      return Response.json(['USD', 'EUR', 'JPY', 'CAD'].map(iso_code => ({ iso_code, name: `${iso_code} name` })));
    }
    const base = url.searchParams.get('base')!;
    const date = url.searchParams.get('date');
    const table = date === OLD ? { EUR: 0.5, JPY: 100, CAD: 1 } : date ? undefined : tables[base];
    if (!table) return new Response('', { status: 503 });
    return Response.json(Object.entries({ [base]: 1, ...table }).map(([quote, rate]) => ({ date: date ?? TODAY, base, quote, rate })));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

const store = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));
const stored = (key: string) => JSON.parse(localStorage.getItem(key)!);
const open = () => render(
  <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false, dedupingInterval: 0 }}>
    <Provider><IntlProvider><Home /></IntlProvider></Provider>
  </SWRConfig>
);
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const amount = () => (screen.getByRole('textbox', { name: /amount \(supports math/ }) as HTMLInputElement);
const order = () => [...document.querySelectorAll('#currencyList #currencyItem a')].map(a => a.textContent!.trim());

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  store('tourSeen', true);
  store('language', 'en');
  store('baseCur', 'usd');
  store('currencyValue', 100);
  store('currency2Display', ['usd', 'eur', 'jpy', 'cad']);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  window.HTMLElement.prototype.scrollTo ??= () => {};
  serve();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.mocked(shareRateCard).mockClear();
});

describe('changing base and amount', () => {
  it('a new base starts from the default amount', async () => {
    store('defaultCurrencyValue', 20);
    open();
    fireEvent.click(await screen.findByText('90.00'));
    expect(await screen.findByText('22.00')).toBeTruthy(); // 20 EUR = 22 USD
    expect(amount().value).toBe('20');
    expect(stored('baseCur')).toBe('eur');
  });

  it('or carries the converted amount over when the default is off', async () => {
    store('isDefaultCurrencyValue', false);
    open();
    fireEvent.click(await screen.findByText('90.00'));
    expect(await screen.findByText('99.00')).toBeTruthy(); // 90 EUR = 99 USD
    expect(amount().value).toBe('90');
  });

  it('a quick amount converts at once and becomes the default', async () => {
    open();
    await screen.findByText('90.00');
    press('500');
    expect(screen.getByText('450.00')).toBeTruthy();
    expect(stored('defaultCurrencyValue')).toBe(500);
    expect(screen.getByRole('button', { name: '500' }).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('historical rates', () => {
  it('shows the chosen day, leaves the last-good cache alone, and returns to today', async () => {
    const fetchMock = serve();
    open();
    await screen.findByText('90.00');
    const cached = localStorage.getItem('lastGood:rates:usd');
    expect(cached).not.toBeNull();
    press('Historical rates');
    fireEvent.change(document.querySelector('input[type="date"]')!, { target: { value: OLD } });
    expect(await screen.findByText('50.00')).toBeTruthy();
    expect(fetchMock.mock.calls.some(c => c[0].includes(`base=USD&date=${OLD}`))).toBe(true);
    expect(localStorage.getItem('lastGood:rates:usd')).toBe(cached);
    press('today');
    expect(await screen.findByText('90.00')).toBeTruthy();
  });
});

describe('row order', () => {
  it('sorts by rate, with pinned rows on top in pin order', async () => {
    store('sortMode', 'value');
    store('pinnedCurrencies', ['eur', 'xxx']);
    store('showPinButtons', true);
    open();
    await screen.findByText('90.00');
    expect(order()).toEqual(['EUR', 'JPY', 'CAD', 'USD']);
    press('Pin CAD to top');
    expect(order()).toEqual(['EUR', 'CAD', 'JPY', 'USD']);
    press('Unpin EUR');
    expect(order()).toEqual(['CAD', 'JPY', 'USD', 'EUR']);
  });

  const drop = (index: number) => {
    const list = document.getElementById('currencyList')!;
    // jsdom drops clientY from drag events; every rect is at 0, rows are 72px.
    const e = createEvent.drop(list);
    Object.defineProperty(e, 'clientY', { value: index * 72 + 10 });
    fireEvent(list, e);
  };

  it('editing shows the custom order; a dragged row lands where it is dropped', async () => {
    store('sortMode', 'value');
    store('isEditing', true);
    open();
    await screen.findByText('90.00');
    expect(order()).toEqual(['USD', 'EUR', 'JPY', 'CAD']);
    fireEvent.dragStart(screen.getAllByLabelText('Drag handle')[3]);
    drop(1);
    expect(order()).toEqual(['USD', 'CAD', 'EUR', 'JPY']);
    expect(stored('currency2Display')).toEqual(['usd', 'cad', 'eur', 'jpy']);
  });

  it('removes a row while editing', async () => {
    store('isEditing', true);
    open();
    await screen.findByText('90.00');
    press('Remove JPY');
    expect(order()).toEqual(['USD', 'EUR', 'CAD']);
  });

  // KNOWN BUG: the drop index counts visible rows but is used on the stored
  // list, which also holds codes the current table has no rate for.
  // `it.fails` turns red once this is fixed: change it to `it` then.
  it.fails('BUG: a drop lands right when a stored currency has no rate', async () => {
    store('isEditing', true);
    store('currency2Display', ['zzz', 'usd', 'eur', 'jpy', 'cad']);
    open();
    await screen.findByText('90.00');
    fireEvent.dragStart(screen.getAllByLabelText('Drag handle')[3]); // CAD
    drop(1); // second visible row
    expect(order()).toEqual(['USD', 'CAD', 'EUR', 'JPY']);
  });
});

describe('sharing', () => {
  it('copies a link that reopens the same base, amount and list', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    store('currency2Display', ['usd', 'cad', 'eur']);
    store('currencyValue', 12.5);
    open();
    await screen.findByText('17.50');
    fireEvent.click(document.querySelector('[data-tour="tour-share"]')!);
    fireEvent.click(screen.getAllByRole('menuitem')[0]);
    expect(await screen.findByText('Copied!')).toBeTruthy();
    const link = new URL(writeText.mock.calls[0][0]);
    expect(window.location.search).toBe(link.search);

    cleanup();
    localStorage.clear();
    store('tourSeen', true);
    store('language', 'en');
    window.history.replaceState(null, '', link.pathname + link.search);
    open();
    expect(await screen.findByText('17.50')).toBeTruthy();
    expect(order()).toEqual(['USD', 'CAD', 'EUR']);
  });

  it('draws the image from the rows on screen, without the base', async () => {
    open();
    await screen.findByText('90.00');
    fireEvent.click(document.querySelector('[data-tour="tour-share"]')!);
    fireEvent.click(screen.getAllByRole('menuitem')[1]);
    await waitFor(() => expect(shareRateCard).toHaveBeenCalledTimes(1));
    expect(vi.mocked(shareRateCard).mock.calls[0][0]).toMatchObject({
      baseCur: 'usd',
      amount: '100',
      rows: [{ code: 'eur', text: '90.00' }, { code: 'jpy', text: '15,000.00' }, { code: 'cad', text: '140.00' }],
    });
  });
});

describe('language', () => {
  it('a first visit opens in the device language and a menu choice sticks', async () => {
    localStorage.removeItem('language');
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['de-AT', 'en']);
    open();
    await waitFor(() => expect(stored('language')).toBe('de'));
    await screen.findByText('90.00');
    fireEvent.click(document.querySelectorAll('button[aria-haspopup="menu"]')[1]);
    const french = screen.getAllByRole('menuitemradio').find(o => /fran/i.test(o.textContent!))!;
    fireEvent.click(french);
    expect(stored('language')).toBe('fr');
    expect(screen.queryAllByRole('menuitemradio')).toEqual([]);
  });
});

describe('top-bar menus', () => {
  // jsdom has no layout: a 320x640 phone, buttons at x=157, menus 220x300 (their size there).
  const rect = (x: number, y: number, w: number, h: number) => new DOMRect(x, y, w, h);
  const isMenu = (el: Element) => el.getAttribute('role') === 'menu';
  const shift = (el: HTMLElement) => (el.style.transform.match(/-?[\d.]+(?=px)/g) ?? []).map(Number);

  it.each([['share', 0], ['language', 1]])('%s menu stays inside a phone view and closes on an outside click', async (_name, index) => {
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(320);
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(640);
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return isMenu(this) ? 220 : 44; });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return isMenu(this) ? 300 : 44; });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this === document.documentElement || this === document.body) return rect(0, 0, 320, 640);
      return isMenu(this) ? rect(0, 0, 220, 300) : rect(157, 20, 44, 44);
    });
    open();
    await screen.findByText('90.00');
    const trigger = document.querySelectorAll('button[aria-haspopup="menu"]')[index];
    fireEvent.click(trigger);
    const menu = screen.getByRole('menu');
    await waitFor(() => expect(shift(menu)).toHaveLength(2));
    const [x, y] = shift(menu);
    expect(x).toBe(320 - 8 - 220); // slid left only as far as it must
    expect(y).toBeGreaterThanOrEqual(20 + 44);
    expect(y).toBeLessThanOrEqual(20 + 44 + 12);

    fireEvent.click(menu.parentElement!.querySelector('button[aria-hidden]')!);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
