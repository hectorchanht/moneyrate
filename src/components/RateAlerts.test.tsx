// @vitest-environment jsdom
// Rate-alert forms: what gets stored, the free / supporter / Pro caps, and what
// the email form sends and tells the user back.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'jotai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RateAlert } from '@/lib/types';
import IntlProvider from './IntlProvider';
import AlertsSection from './RateAlerts';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const alert = (over: Partial<RateAlert> = {}): RateAlert => ({
  id: 'a1', from: 'usd', to: 'jpy', target: 160, direction: 'above', kind: 'target',
  triggered: false, createdAt: 1, ...over,
});
const seed = (n: number) =>
  localStorage.setItem('rateAlerts', JSON.stringify(Array.from({ length: n }, (_, i) => alert({ id: `s${i}` }))));
const stored = (): RateAlert[] => JSON.parse(localStorage.getItem('rateAlerts') ?? '[]');

const renderAlerts = (currencies = ['usd', 'jpy', 'eur']) =>
  render(<Provider><IntlProvider><AlertsSection currencies={currencies} baseCur="usd" /></IntlProvider></Provider>);

const add = (target: string, label = 'Target rate') => {
  fireEvent.change(screen.getByLabelText(label), { target: { value: target } });
  fireEvent.click(screen.getByRole('button', { name: 'Add alert' }));
};

describe('push alerts', () => {
  it('stores the alert for base -> first other currency and clears the target', () => {
    renderAlerts();
    add('160.5');
    expect(stored()).toHaveLength(1);
    expect(stored()[0]).toMatchObject({ from: 'usd', to: 'jpy', target: 160.5, direction: 'above', kind: 'target', triggered: false });
    expect((screen.getByLabelText('Target rate') as HTMLInputElement).value).toBe('');
    expect(screen.getByText(/1 USD ≥ 160\.5 JPY/)).toBeTruthy();
  });

  it('stores a falling % move alert', () => {
    renderAlerts();
    fireEvent.click(screen.getByRole('radio', { name: '% Move' }));
    fireEvent.click(screen.getByRole('radio', { name: /falls/i }));
    add('3', 'Move %');
    expect(stored()[0]).toMatchObject({ kind: 'pct', direction: 'below', target: 3 });
    expect(screen.getByText(/USD→JPY ↘ ≤3%/)).toBeTruthy();
  });

  it.each(['', '0', '-5', 'abc'])('does not store a target of %j', (target) => {
    renderAlerts();
    add(target);
    expect(stored()).toEqual([]);
  });

  it('does not store an alert when there is no second currency', () => {
    renderAlerts(['usd']);
    add('1');
    expect(stored()).toEqual([]);
  });

  it('free plan stops at 3 and says why', () => {
    seed(3);
    renderAlerts();
    add('170');
    expect(stored()).toHaveLength(3);
    expect(screen.getByText(/Free plan allows 3 alerts/)).toBeTruthy();
  });

  it('a supporter can add a 4th but not an 11th', () => {
    localStorage.setItem('dawn_supporter', '1');
    seed(3);
    renderAlerts();
    add('170');
    expect(stored()).toHaveLength(4);
    cleanup();

    seed(10);
    renderAlerts();
    add('170');
    expect(stored()).toHaveLength(10);
    expect(screen.getByText(/Supporter plan allows 10 alerts/)).toBeTruthy();
  });

  it('Pro has no cap', () => {
    localStorage.setItem('pro', 'true');
    seed(10);
    renderAlerts();
    add('170');
    expect(stored()).toHaveLength(11);
  });

  it('re-arms and deletes only the chosen alert', () => {
    localStorage.setItem('rateAlerts', JSON.stringify([
      alert({ id: 'fired', triggered: true }), alert({ id: 'other', to: 'eur' }),
    ]));
    renderAlerts();
    fireEvent.click(screen.getByRole('button', { name: 'Re-arm' }));
    expect(stored().map(a => [a.id, a.triggered])).toEqual([['fired', false], ['other', false]]);

    fireEvent.click(screen.getByRole('button', { name: 'Delete 1 USD JPY' }));
    expect(stored().map(a => a.id)).toEqual(['other']);
  });

  it('shows an alert stored before `kind` existed as a target alert', () => {
    localStorage.setItem('rateAlerts', JSON.stringify([{ ...alert(), kind: undefined }]));
    renderAlerts();
    expect(screen.getByText(/1 USD ≥ 160 JPY/)).toBeTruthy();
  });
});

describe('notification permission', () => {
  const browser = (permission: string, answer = permission) => {
    const requestPermission = vi.fn(async () => answer);
    vi.stubGlobal('Notification', { permission, requestPermission });
    return requestPermission;
  };
  const enable = () => screen.queryByRole('button', { name: /Enable notifications/ });

  it('is asked for only on a click, and the button goes once granted', async () => {
    const request = browser('default', 'granted');
    renderAlerts();
    expect(request).not.toHaveBeenCalled();
    fireEvent.click(enable()!);
    await waitFor(() => expect(enable()).toBeNull());
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('a refusal keeps the button and says where to undo it', async () => {
    browser('default', 'denied');
    renderAlerts();
    fireEvent.click(enable()!);
    await waitFor(() => expect(enable()!.textContent).toMatch(/blocked — allow in browser settings/));
  });

  it('is not offered when already granted', async () => {
    browser('granted');
    renderAlerts();
    await waitFor(() => expect(enable()).toBeNull());
  });
});

describe('email alerts', () => {
  const openEmail = (email: string, target = '160') => {
    renderAlerts();
    fireEvent.click(screen.getByRole('tab', { name: 'Email' }));
    fireEvent.change(screen.getByLabelText('Email', { selector: 'input' }), { target: { value: email } });
    fireEvent.change(screen.getByLabelText('Target rate'), { target: { value: target } });
  };
  const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Notify me' }));

  it('posts the pair, direction and numeric target', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    openEmail('a@example.com');
    submit();
    await screen.findByText(/Subscribed/);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/alerts/subscribe');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({
      email: 'a@example.com', base: 'usd', target: 'jpy', direction: 'above', target_rate: 160,
    });
  });

  it.each([
    [409, /already has an active alert/],
    [503, /aren't configured yet/],
    [500, /Something went wrong/],
  ])('HTTP %i is explained and never reads as subscribed', async (status, message) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status })));
    openEmail('a@example.com');
    submit();
    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.queryByText(/Subscribed/)).toBeNull();
  });

  it('a network failure is reported and can be retried', async () => {
    const fetchMock = vi.fn(async () => { throw new TypeError('offline'); });
    vi.stubGlobal('fetch', fetchMock);
    openEmail('a@example.com');
    submit();
    await screen.findByText(/Something went wrong/);
    submit();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it.each([['nope', '160'], ['a@b', '160'], ['a@example.com', '0']])('does not send %j with target %j', (email, target) => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    openEmail(email, target);
    submit();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
