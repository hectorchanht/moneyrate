// @vitest-environment jsdom
// Settings that hold paid or hard-to-recover state: Pro license, supporter
// status, "reset all", and the currency list itself.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'jotai';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CurrencyListModal, { ProSettings, SponsoredStripSettings } from './CurrencyListModal';
import IntlProvider from './IntlProvider';

vi.mock('next/image', () => ({ default: () => null }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const show = (ui: ReactNode) => render(<Provider><IntlProvider>{ui}</IntlProvider></Provider>);
const reply = (body: unknown, status = 200) => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};
const hidden = { hidden: true }; // the <dialog> is closed in jsdom

describe('Pro license', () => {
  const activate = (key: string, button = 'Activate') => {
    fireEvent.change(screen.getByLabelText('Pro license key'), { target: { value: key } });
    fireEvent.click(screen.getByRole('button', { name: button }));
  };

  it('a valid key is trimmed, escaped, stored and unlocks Pro', async () => {
    const fetchMock = reply({ valid: true });
    show(<ProSettings />);
    activate('  KEY&1  ');
    await screen.findByText(/Pro activated/);
    expect(fetchMock).toHaveBeenCalledWith('/api/license?key=KEY%261');
    expect(localStorage.getItem('licenseKey')).toBe('"KEY&1"');
    expect(localStorage.getItem('pro')).toBe('true');
  });

  it('an invalid key does not unlock Pro and is not stored', async () => {
    reply({ valid: false });
    show(<ProSettings />);
    activate('BAD');
    await screen.findByText(/didn't verify/);
    expect(localStorage.getItem('pro')).not.toBe('true');
    expect(localStorage.getItem('licenseKey')).toBeNull();
  });

  it('being offline during a re-verify does not take Pro away', async () => {
    localStorage.setItem('pro', 'true');
    localStorage.setItem('licenseKey', '"KEY-1"');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    show(<ProSettings />);
    activate('KEY-1', 'Re-verify');
    await screen.findByText(/didn't verify/);
    expect(localStorage.getItem('pro')).toBe('true');
  });

  it('Remove clears both the key and Pro', () => {
    localStorage.setItem('pro', 'true');
    localStorage.setItem('licenseKey', '"KEY-1"');
    show(<ProSettings />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(localStorage.getItem('pro')).toBe('false');
    expect(localStorage.getItem('licenseKey')).toBe('""');
  });
});

describe('supporter status', () => {
  const verify = () => {
    fireEvent.change(screen.getByLabelText('Tip license key'), { target: { value: ' TIP-1 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
  };

  it('a verified tip marks the supporter but leaves the strip showing', async () => {
    const fetchMock = reply({ ok: true });
    show(<SponsoredStripSettings />);
    verify();
    await waitFor(() => expect(localStorage.getItem('dawn_supporter')).toBe('1'));
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({ licenseKey: 'TIP-1' });
    expect(localStorage.getItem('dawn_tip_license_key')).toBe('TIP-1');
    expect(localStorage.getItem('dawn_sponsored_hidden')).toBeNull();
  });

  it('a rejected tip key grants nothing', async () => {
    reply({ ok: false }, 400);
    show(<SponsoredStripSettings />);
    verify();
    await screen.findByText(/didn't verify/);
    expect(localStorage.getItem('dawn_supporter')).toBeNull();
  });

  it('the hide toggle is reversible and announces each change', async () => {
    localStorage.setItem('dawn_supporter', '1');
    const onChange = vi.fn();
    window.addEventListener('dawn-sponsored-visibility', onChange);
    show(<SponsoredStripSettings />);
    const toggle = await screen.findByRole('switch');
    fireEvent.click(toggle);
    expect(localStorage.getItem('dawn_sponsored_hidden')).toBe('1');
    fireEvent.click(toggle);
    expect(localStorage.getItem('dawn_sponsored_hidden')).toBeNull();
    expect(onChange).toHaveBeenCalledTimes(2);
    window.removeEventListener('dawn-sponsored-visibility', onChange);
  });

  it('a key stored by the old auto-hide flow still counts as a supporter', async () => {
    localStorage.setItem('dawn_tip_license_key', 'OLD');
    show(<SponsoredStripSettings />);
    await screen.findByRole('switch');
    expect(localStorage.getItem('dawn_supporter')).toBe('1');
  });
});

describe('copying the tip key', () => {
  const copy = () => fireEvent.click(screen.getByRole('button', { name: 'Copy tip license key' }));
  const clipboard = (writeText: (text: string) => Promise<void>) =>
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

  it('copies the stored key', async () => {
    const writeText = vi.fn(async (_text: string) => {});
    clipboard(writeText);
    localStorage.setItem('dawn_tip_license_key', 'TIP-1');
    show(<SponsoredStripSettings />);
    await screen.findByDisplayValue('TIP-1');
    copy();
    expect(writeText.mock.calls).toEqual([['TIP-1']]);
  });

  // jsdom has no inert: that this copies nothing inside the open dialog is pinned in e2e/dialogs.spec.ts.
  it('falls back to copying a selected field when the clipboard is refused, and removes the field', async () => {
    clipboard(async () => { throw new DOMException('denied', 'NotAllowedError'); });
    let copied = '';
    // jsdom has no execCommand; the real one copies the selected text.
    const execCommand = vi.fn((_command: string) => {
      const field = document.querySelector('textarea')!;
      copied = field.value.slice(field.selectionStart, field.selectionEnd);
      return true;
    });
    Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });
    localStorage.setItem('dawn_tip_license_key', 'TIP-1');
    show(<SponsoredStripSettings />);
    await screen.findByDisplayValue('TIP-1');
    copy();
    await waitFor(() => expect(execCommand.mock.calls).toEqual([['copy']]));
    expect(copied).toBe('TIP-1');
    expect(document.querySelector('textarea')).toBeNull();
    delete (document as { execCommand?: unknown }).execCommand;
  });
});

describe('currency list', () => {
  const names = { usd: 'US Dollar', eur: 'Euro', jpy: 'Japanese Yen' };

  it('adds and removes a currency, and filters by code or name', () => {
    localStorage.setItem('currency2Display', '["usd"]');
    show(<CurrencyListModal data={names} baseCur="usd" />);
    fireEvent.click(screen.getByRole('button', { name: 'Add EUR to list', ...hidden }));
    expect(JSON.parse(localStorage.getItem('currency2Display')!)).toEqual(['usd', 'eur']);
    fireEvent.click(screen.getByRole('button', { name: 'Remove USD from list', ...hidden }));
    expect(JSON.parse(localStorage.getItem('currency2Display')!)).toEqual(['eur']);

    fireEvent.change(screen.getByLabelText('Filter currencies'), { target: { value: ' YEN ' } });
    expect(screen.getByText('Japanese Yen')).toBeTruthy();
    expect(screen.queryByText('Euro')).toBeNull();
  });
});

describe('reset all settings', () => {
  // The reset ends in location.reload(), which jsdom only logs as "not implemented".
  const openAndReset = (confirmed: boolean) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('confirm', vi.fn(() => confirmed));
    show(<CurrencyListModal data={{ usd: 'US Dollar' }} baseCur="usd" />);
    fireEvent.click(screen.getByRole('tab', { name: 'Settings', ...hidden }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset all settings', ...hidden }));
  };

  it('changes nothing when the user declines', () => {
    localStorage.setItem('pro', 'true');
    localStorage.setItem('baseCur', '"eur"');
    openAndReset(false);
    expect(localStorage.getItem('pro')).toBe('true');
    expect(localStorage.getItem('baseCur')).toBe('"eur"');
  });

  it('clears saved state, and leaves keys of other apps on the origin alone', () => {
    localStorage.setItem('pro', 'true');
    localStorage.setItem('licenseKey', '"KEY-1"');
    localStorage.setItem('baseCur', '"eur"');
    localStorage.setItem('tourSeen', 'true');
    localStorage.setItem('rateAlerts', '[]');
    localStorage.setItem('other-app', 'keep');
    openAndReset(true);
    expect(localStorage.getItem('baseCur')).toBeNull();
    expect(localStorage.getItem('tourSeen')).toBeNull();
    expect(localStorage.getItem('rateAlerts')).toBeNull();
    expect(localStorage.getItem('licenseKey')).toBe('""');
    expect(localStorage.getItem('pro')).toBe('false');
    expect(localStorage.getItem('other-app')).toBe('keep');
  });

  // `it.fails` turns red once this is fixed: change it to `it` then.
  // atoms.ts: 'system' is "never the factory default"; first visit opens dark.
  it.fails('BUG: reset returns the theme to the dark factory default', () => {
    localStorage.setItem('themeMode', '"light"');
    openAndReset(true);
    expect(localStorage.getItem('themeMode') ?? '"dark"').toBe('"dark"');
  });
});
