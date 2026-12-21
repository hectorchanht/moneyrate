// @vitest-environment jsdom
// The /batch, /trip and /compare pages, from typed input to the money shown.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import IntlProvider from '@/components/IntlProvider';
import BatchPage from './batch/page';
import ComparePage from './compare/page';
import TripPage from './trip/page';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = (ui: ReactElement) => render(<IntlProvider>{ui}</IntlProvider>);
const text = () => document.body.textContent ?? '';
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

// /api/convert stub: rate by target code; a missing code answers 404.
const rates = (table: Record<string, number>) => {
  const fetchMock = vi.fn(async (url: string) => {
    const rate = table[new URL(url, 'http://x').searchParams.get('to')!];
    return rate === undefined ? new Response('{}', { status: 404 }) : Response.json({ rate });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

const pick = async (label: string, code: string) => {
  const user = userEvent.setup();
  await user.click(screen.getByRole('combobox', { name: label }));
  await user.click(await screen.findByRole('option', { name: code }));
};

describe('/batch', () => {
  it('converts every amount with one rate request and totals both sides', async () => {
    const fetchMock = rates({ HKD: 7.8 });
    show(<BatchPage />);
    type(/^Amounts/, '100\n$50, 25.5');
    press('Convert all');
    await screen.findByText('Total');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(text()).toContain('780 HKD');
    expect(text()).toContain('390 HKD');
    expect(text()).toContain('175.5 USD =1,368.9 HKD');
  });

  it('leaves a removed amount out of the total', async () => {
    rates({ HKD: 10 });
    show(<BatchPage />);
    type(/^Amounts/, '100, 50');
    fireEvent.click(screen.getByRole('button', { name: /remove.*50/i }));
    press('Convert all');
    await screen.findByText('Total');
    expect(text()).toContain('100 USD =1,000 HKD');
  });

  it('asks for nothing when there is no amount', () => {
    const fetchMock = rates({ HKD: 7.8 });
    show(<BatchPage />);
    type(/^Amounts/, 'abc');
    press('Convert all');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // `it.fails` turns red once these are fixed: change them to `it` then.
  it.fails('BUG: says so when no rate is available', async () => {
    const fetchMock = rates({});
    show(<BatchPage />);
    type(/^Amounts/, '100');
    press('Convert all');
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await screen.findByText(/No rates available/, {}, { timeout: 300 });
  });

  it.fails('BUG: does not relabel an old result when the target currency changes', async () => {
    rates({ HKD: 7.8 });
    show(<BatchPage />);
    type(/^Amounts/, '100');
    press('Convert all');
    await screen.findByText('Total');
    await pick('To', 'JPY');
    expect(text()).not.toContain('780 JPY');
  });
});

describe('/trip', () => {
  it('shows each destination net of the FX fee', async () => {
    rates({ JPY: 150, EUR: 0.9, GBP: 0.8, CAD: 1.4 });
    show(<TripPage />);
    press('Calculate');
    const jpy = (await screen.findByText('146,250')).closest('li')!.textContent!;
    expect(jpy).toContain('Before fee: 150,000');
    expect(jpy).toContain('Fee: 3,750');
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
  });

  it.each(['', '-5'])('treats a fee of %j as no fee', async (fee) => {
    rates({ JPY: 150 });
    show(<TripPage />);
    type('FX fee %', fee);
    press('Calculate');
    await screen.findByText('150,000');
  });

  it('skips a destination without a rate, and explains when none has one', async () => {
    rates({ EUR: 0.9 });
    show(<TripPage />);
    press('Calculate');
    await screen.findByText('877.5');
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    cleanup();

    rates({});
    show(<TripPage />);
    press('Calculate');
    await screen.findByText(/No rates available/);
  });

  // `it.fails` turns red once this is fixed: change it to `it` then.
  it.fails('BUG: a budget typed as "1,000" is not read as 1', async () => {
    rates({ JPY: 150 });
    show(<TripPage />);
    type('Budget', '1,000');
    press('Calculate');
    await screen.findByText(/Before fee/);
    expect(text()).not.toContain('Before fee: 150Fee');
  });
});

describe('/compare', () => {
  const compare = (their: string) => {
    show(<ComparePage />);
    type(/^Their rate/, their);
    press('Compare');
  };

  it('shows the market rate, and the signed spread', async () => {
    rates({ JPY: 20 });
    compare('19');
    await screen.findByText('-5.00%');
    expect(text()).toContain('1 HKD = 20 JPY');
    expect(text()).toContain('theirs 19,000 JPY');
  });

  it('calls a quote within 0.05% of the market a match', async () => {
    rates({ JPY: 20 });
    compare('20.001');
    await screen.findByText(/Basically at market/);
  });

  it.each(['', '0', '-1'])('asks for nothing for a quote of %j', (their) => {
    const fetchMock = rates({ JPY: 20 });
    compare(their);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // `it.fails` turns red once these are fixed: change them to `it` then.
  // The page asks "You pay" HKD / "You buy" JPY: "1 HKD = 19 JPY" against a market of 20 hands the customer fewer yen;
  // spreadPct's own comment says so ("you receive less foreign currency").
  it.fails('BUG: fewer yen per dollar than the market is not a "good deal"', async () => {
    rates({ JPY: 20 });
    compare('19');
    await screen.findByText('-5.00%');
    expect(text()).not.toContain('good deal');
  });

  it.fails('BUG: does not relabel an old market rate when the currency changes', async () => {
    rates({ JPY: 20 });
    compare('19');
    await screen.findByText('-5.00%');
    await pick('You buy', 'EUR');
    expect(text()).not.toContain('1 HKD = 20 EUR');
  });

  it.fails('BUG: fills in both currency placeholders of the per-1,000 line', async () => {
    rates({ JPY: 20 });
    compare('19');
    await screen.findByText('-5.00%');
    expect(text()).not.toContain('{to}');
  });

  it.fails('BUG: says something when no market rate is available', async () => {
    const fetchMock = rates({});
    show(<ComparePage />);
    type(/^Their rate/, '19');
    const before = text();
    press('Compare');
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Compare' })).not.toBeNull());
    expect(text()).not.toBe(before);
  });
});
