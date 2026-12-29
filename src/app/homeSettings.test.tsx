// @vitest-environment jsdom
// Settings, driven through the real Settings tab and read back from the rows on
// the homepage; plus the two list paths only a long or searched list reaches.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'jotai';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import IntlProvider from '@/components/IntlProvider';
import ThemeApplier from '@/components/ThemeApplier';
import { translations } from '@/lib/translations';
import Home from './page';

// Each test draws the whole page: the 5s default is too tight on a busy machine.
vi.setConfig({ testTimeout: 20_000 });
vi.mock('next/image', () => ({ default: () => null }));

const TODAY = new Date().toISOString().slice(0, 10);
const YESTERDAY = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
const RATES: Record<string, number> = { EUR: 0.9, JPY: 150, CAD: 1.4 };

// Frankfurter answers for a USD base; the mirrors are down.
const serve = (latest = RATES, yesterday = RATES) =>
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = new URL(input, 'http://localhost');
    if (url.hostname !== 'api.frankfurter.dev') return new Response('', { status: 503 });
    if (url.pathname === '/v2/currencies') {
      return Response.json(['USD', ...Object.keys(latest)].map(iso_code => ({ iso_code, name: `${iso_code} name` })));
    }
    const date = url.searchParams.get('date');
    const table = date === YESTERDAY ? yesterday : latest;
    return Response.json(Object.entries({ USD: 1, ...table }).map(([quote, rate]) => ({ date: date ?? TODAY, base: 'USD', quote, rate })));
  }));

const store = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));
const stored = (key: string) => JSON.parse(localStorage.getItem(key)!);
const open = () => render(
  <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false, dedupingInterval: 0 }}>
    <Provider><IntlProvider><ThemeApplier /><Home /></IntlProvider></Provider>
  </SWRConfig>
);
const order = () => [...document.querySelectorAll('#currencyList #currencyItem a')].map(a => a.textContent!.trim());

// jsdom has <dialog> but not showModal/close; these keep only the `open` flag.
const dialog = window.HTMLDialogElement.prototype;
const openSettings = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Open currency list and settings' }));
  const modal = document.getElementById('currency_list_modal') as HTMLDialogElement;
  expect(modal.open).toBe(true);
  fireEvent.click(within(modal).getByRole('tab', { name: 'Settings' }));
  return within(modal);
};
// By id and text: role queries over the whole page take seconds on a busy machine.
const pick = async (id: string, option: string) => {
  if (!document.getElementById(id)) openSettings();
  fireEvent.click(document.getElementById(id)!);
  const find = () => [...document.querySelectorAll('[role="option"]')].find(o => o.textContent === option);
  await waitFor(() => expect(find()).toBeTruthy());
  fireEvent.click(find()!);
};
const flip = (name: string) => fireEvent.click(openSettings().getByRole('switch', { name }));
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  store('tourSeen', true);
  store('language', 'en');
  store('baseCur', 'usd');
  store('currencyValue', 100);
  store('currency2Display', ['usd', 'eur', 'jpy', 'cad']);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  window.HTMLElement.prototype.scrollTo ??= () => {};
  dialog.showModal = function () { this.open = true; };
  dialog.close = function () { this.open = false; };
  // jsdom has no matchMedia: a device that prefers light.
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  serve();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('settings change the homepage at once', () => {
  it('decimal places reformat the rows and are kept', async () => {
    open();
    await screen.findByText('90.00');
    type(openSettings().getByLabelText('Decimal places'), '4');
    expect(screen.getByText('90.0000')).toBeTruthy();
    expect(stored('defaultCurrencyValueDp')).toBe(4);
  });

  it('24h change appears on the rows with the sign of the move', async () => {
    serve({ EUR: 0.9, JPY: 165, CAD: 1.4 }, { EUR: 1, JPY: 150, CAD: 1.4 });
    open();
    await screen.findByText('90.00');
    expect(screen.queryByText(/▲ 10\.00%/)).toBeNull();
    fireEvent.click(openSettings().getByRole('switch', { name: 'Show 24h change' }));
    expect(await screen.findByText(/▲ 10\.00%/)).toBeTruthy(); // JPY 150 -> 165
    expect(screen.getByText(/▼ 10\.00%/)).toBeTruthy(); // EUR 1 -> 0.9
  });

  it('edit mode swaps copy buttons for remove buttons', async () => {
    open();
    await screen.findByText('90.00');
    fireEvent.click(openSettings().getByRole('switch', { name: 'Edit list' }));
    expect(screen.getByRole('button', { name: 'Remove JPY' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Copy JPY value' })).toBeNull();
  });

  it('the tab strip closes the dialog', async () => {
    open();
    await screen.findByText('90.00');
    fireEvent.click(openSettings().getByRole('tab', { name: 'Close' }));
    expect((document.getElementById('currency_list_modal') as HTMLDialogElement).open).toBe(false);
  });

  it('the bell in the toolkit opens the rate-alert dialog', async () => {
    open();
    await screen.findByText('90.00');
    const modal = document.getElementById('rate_alerts_modal') as HTMLDialogElement;
    expect(modal.open).toBe(false);
    fireEvent.click(within(document.querySelector('section[aria-label="Toolkit"]') as HTMLElement).getAllByRole('button')[0]);
    expect(modal.open).toBe(true);
    expect(within(modal).getByLabelText('Target rate')).toBeTruthy();
  });
});

describe('display settings', () => {
  it('sorting by name, rate and 24h change reorders the rows, and custom restores the saved order', async () => {
    // EUR -10%, JPY +10%, CAD and USD unchanged
    serve({ EUR: 0.9, JPY: 165, CAD: 1.4 }, { EUR: 1, JPY: 150, CAD: 1.4 });
    open();
    await screen.findByText('90.00');
    await pick('settings-sort', 'Name (A–Z)');
    expect(order()).toEqual(['CAD', 'EUR', 'JPY', 'USD']);
    await pick('settings-sort', 'Value (high to low)');
    expect(order()).toEqual(['JPY', 'CAD', 'USD', 'EUR']);
    await pick('settings-sort', '24h change (high to low)');
    await waitFor(() => expect(order()[0]).toBe('JPY'));
    expect(order().at(-1)).toBe('EUR');
    await pick('settings-sort', 'Custom order');
    expect(order()).toEqual(['USD', 'EUR', 'JPY', 'CAD']);
    expect(stored('sortMode')).toBe('custom');
  });

  it('the theme select repaints the page and is kept', async () => {
    open();
    await screen.findByText('90.00');
    const theme = () => document.documentElement.getAttribute('data-theme');
    expect(theme()).toBe('dark');
    await pick('settings-theme', 'Light');
    expect(theme()).toBe('light');
    expect(stored('themeMode')).toBe('light');
    await pick('settings-theme', 'Dark');
    expect(theme()).toBe('dark');
    await pick('settings-theme', 'System');
    expect(theme()).toBe('light'); // the stubbed device prefers light
  });

  it('the language select translates the settings themselves and is kept', async () => {
    open();
    await screen.findByText('90.00');
    await pick('settings-language', '繁體中文');
    expect(stored('language')).toBe('zh-TW');
    expect(await screen.findByRole('switch', { name: translations['zh-TW'].settings.compactRows, hidden: true })).toBeTruthy();
    expect(screen.queryByRole('switch', { name: 'Compact rows', hidden: true })).toBeNull();
  });

  it('compact rows make every row shorter', async () => {
    open();
    await screen.findByText('90.00');
    const heights = () => new Set([...document.querySelectorAll('#currencyItem a')].map(a => a.className.match(/\bh-\[(\d+)px\]/)?.[1]));
    const [before] = heights();
    flip('Compact rows');
    const after = heights();
    expect(after.size).toBe(1);
    expect(Number([...after][0])).toBeLessThan(Number(before));
  });
});

describe('row buttons and feedback', () => {
  it('the copy format decides what a row copies', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    open();
    await screen.findByText('90.00');
    const copy = () => fireEvent.click(screen.getByRole('button', { name: 'Copy EUR value' }));
    copy();
    expect(writeText).toHaveBeenLastCalledWith('100 USD = 90.00 EUR');
    await pick('settings-copy-format', translations.en.settings.copyFormatValue);
    copy();
    expect(writeText).toHaveBeenLastCalledWith('90.00 EUR');
  });

  it('pin and copy buttons come and go with their switches', async () => {
    open();
    await screen.findByText('90.00');
    const has = (name: string) => screen.queryByRole('button', { name }) !== null;
    expect([has('Pin EUR to top'), has('Copy EUR value')]).toEqual([false, true]);
    flip(translations.en.settings.pinButtons);
    flip(translations.en.settings.copyButtons);
    expect([has('Pin EUR to top'), has('Copy EUR value')]).toEqual([true, false]);
    expect([stored('showPinButtons'), stored('showCopyButtons')]).toEqual([true, false]);
  });

  it('haptics off silences the phone, and on buzzes at once', async () => {
    const vibrate = vi.fn();
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    open();
    await screen.findByText('90.00');
    const quick = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
    quick('500');
    expect(vibrate).toHaveBeenCalledTimes(1);
    flip(translations.en.settings.haptics);
    quick('200');
    expect(vibrate).toHaveBeenCalledTimes(1);
    flip(translations.en.settings.haptics);
    expect(vibrate).toHaveBeenCalledTimes(2);
  });
});

describe('amount settings', () => {
  it('the default amount is what a new base starts from', async () => {
    open();
    await screen.findByText('90.00');
    type(openSettings().getByLabelText('Default amount'), '30');
    fireEvent.click(screen.getByRole('button', { name: 'Set EUR as base currency' }));
    expect(stored('currencyValue')).toBe(30);
  });

  it('with the reset switched off, the converted amount carries over instead', async () => {
    open();
    await screen.findByText('90.00');
    flip(translations.en.settings.resetOnBaseSwitch);
    fireEvent.click(screen.getByRole('button', { name: 'Set EUR as base currency' }));
    expect(stored('currencyValue')).toBe(90);
  });
});

describe('settings that break the homepage', () => {
  // KNOWN BUG: any whole number is stored, but toLocaleString throws a RangeError
  // below 0 and above 100, so the page falls to error.tsx. The value is already
  // saved, so "Try again" and a reload fail too, until site data is cleared.
  // `it.fails` turns red once this is fixed: change it to `it` then.
  it.fails.each(['-1', '101'])('BUG: %s decimal places does not crash the page', async (dp) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    open();
    await screen.findByText('90.00');
    type(openSettings().getByLabelText('Decimal places'), dp);
    expect(order()).toEqual(['USD', 'EUR', 'JPY', 'CAD']);
  });

  // KNOWN BUG: codes are stored as typed, but rates are keyed in lowercase, so
  // following the field's own hint ("USD, EUR, JPY") empties the list.
  it.fails('BUG: the currencies field accepts codes the way its hint writes them', async () => {
    open();
    await screen.findByText('90.00');
    type(openSettings().getByLabelText(/Comma-separated codes/), 'USD, EUR, JPY');
    expect(order()).toEqual(['USD', 'EUR', 'JPY']);
  });

  // KNOWN BUG: the field is redrawn from the parsed list on every key, which eats
  // a trailing comma, so a code can only be added by pasting.
  it.fails('BUG: a code can be typed at the end of the currencies field', async () => {
    store('currency2Display', ['usd', 'eur']);
    open();
    await screen.findByText('90.00');
    await userEvent.type(openSettings().getByLabelText(/Comma-separated codes/), ', jpy');
    expect(stored('currency2Display')).toEqual(['usd', 'eur', 'jpy']);
  });
});

describe('long lists', () => {
  it('more than 40 rows scroll in a window that renders only what is visible', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    const codes = Array.from({ length: 60 }, (_, i) => `x${String.fromCharCode(97 + Math.floor(i / 26))}${String.fromCharCode(97 + (i % 26))}`);
    serve(Object.fromEntries(codes.map((c, i) => [c.toUpperCase(), i + 2])));
    store('currency2Display', ['usd', ...codes]);
    open();
    expect(await screen.findByText('200.00')).toBeTruthy(); // xaa, the first code
    const rows = document.querySelectorAll('#currencyItem').length;
    expect(rows).toBeGreaterThan(0);
    expect(rows).toBeLessThan(codes.length);
    expect(document.getElementById('currencyList')).toBeNull();

    // Editing needs every row in the page for drag and drop.
    fireEvent.click(openSettings().getByRole('switch', { name: 'Edit list' }));
    await waitFor(() => expect(order()).toHaveLength(codes.length + 1));
  });
});
