// @vitest-environment jsdom
// T28 seam (Dawn-App-Playbook §E "Slow buttons show a spinner"): every async
// button in MoneyRate stays busy (aria-busy + blocked + spinner in the icon's
// place, label kept) until its reply is back. Fails if a button goes back to a
// greyed-only / text-placeholder state or can be double-submitted.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProSettings, SponsoredStripSettings } from './CurrencyListModal';
import InstallButton from './InstallButton';
import IntlProvider from './IntlProvider';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// A fetch that stays pending until the test releases it.
const holdFetch = (body: unknown) => {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const fetchMock = vi.fn(async () => {
    await gate;
    return { json: async () => body } as Response;
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, release };
};

const expectBusy = (btn: HTMLElement) => {
  expect(btn.getAttribute('aria-busy')).toBe('true');
  // Astryx renders its Spinner (role=status / svg) inside the button while busy.
  expect(btn.querySelector('[role="status"], svg')).not.toBeNull();
};

describe('T28 slow buttons show a spinner', () => {
  it('Pro "Activate" stays busy until /api/license answers, label kept, no double submit', async () => {
    const { fetchMock, release } = holdFetch({ valid: false });
    render(<ProSettings />);
    fireEvent.change(screen.getByLabelText('Pro license key'), { target: { value: 'KEY-1' } });
    const btn = screen.getByRole('button', { name: 'Activate' });
    expect(btn.getAttribute('aria-busy')).toBeNull();

    fireEvent.click(btn);
    const busy = screen.getByRole('button', { name: 'Activate' });
    expectBusy(busy);
    expect(screen.queryByText(/Checking…/)).toBeNull();
    fireEvent.click(busy);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => { release(); });
    expect(screen.getByRole('button', { name: 'Activate' }).getAttribute('aria-busy')).toBeNull();
  });

  it('tip "Verify" stays busy until /api/verify-tip answers, no double submit', async () => {
    const { fetchMock, release } = holdFetch({ ok: false });
    render(<IntlProvider><SponsoredStripSettings /></IntlProvider>);
    fireEvent.change(screen.getByLabelText('Tip license key'), { target: { value: 'TIP-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    const busy = screen.getByRole('button', { name: 'Verify' });
    expectBusy(busy);
    fireEvent.click(busy);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => { release(); });
    expect(screen.getByRole('button', { name: 'Verify' }).getAttribute('aria-busy')).toBeNull();
  });

  it('"Install app" stays busy while the native prompt is open; prompt() is called once', async () => {
    render(<InstallButton />);
    let choose!: (v: { outcome: 'dismissed' }) => void;
    const evt = new Event('beforeinstallprompt') as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: string }>;
    };
    evt.prompt = vi.fn().mockResolvedValue(undefined);
    evt.userChoice = new Promise((r) => { choose = r; });
    act(() => { fireEvent(window, evt); });

    const btn = await screen.findByRole('button', { name: /install app/i });
    await act(async () => { fireEvent.click(btn); });
    const busy = screen.getByRole('button', { name: /install app/i });
    expectBusy(busy);
    await act(async () => { fireEvent.click(busy); });
    expect(evt.prompt).toHaveBeenCalledTimes(1);

    await act(async () => { choose({ outcome: 'dismissed' }); });
    expect(screen.queryByRole('button', { name: /install app/i })).toBeNull();
  });
});
