// @vitest-environment jsdom
// The two mount-once components in the root layout: analytics and service worker.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PostHogProvider from './PostHogProvider';
import ServiceWorkerRegister from './ServiceWorkerRegister';
import { initAnalytics, track } from '@/lib/analytics';

vi.mock('@/lib/analytics', () => ({ initAnalytics: vi.fn(), track: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('PostHogProvider', () => {
  beforeEach(() => window.history.replaceState(null, '', '/'));

  it('reports the first open once per browser, with the referrer host only', () => {
    window.history.replaceState(null, '', '/?utm_source=hn&email=a@b.com');
    vi.spyOn(document, 'referrer', 'get').mockReturnValue('https://news.example.com/item?user=bob');
    render(<PostHogProvider>app</PostHogProvider>);
    cleanup();
    render(<PostHogProvider>app</PostHogProvider>);
    expect(initAnalytics).toHaveBeenCalled();
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith('app_first_open', {
      referrer: 'news.example.com', utm_source: 'hn', locale: navigator.language,
    });
  });

  it('still renders the app when localStorage is blocked', () => {
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    render(<PostHogProvider>app</PostHogProvider>);
    expect(screen.getByText('app')).toBeTruthy();
    expect(track).not.toHaveBeenCalled();
  });
});

describe('ServiceWorkerRegister', () => {
  const register = vi.fn();
  beforeEach(() => {
    register.mockReset().mockResolvedValue({});
    Object.defineProperty(navigator, 'serviceWorker', { value: { register }, configurable: true });
  });
  afterEach(() => { delete (navigator as { serviceWorker?: unknown }).serviceWorker; });

  it('registers /sw.js in production and survives a refusal', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    register.mockRejectedValue(new Error('denied'));
    render(<ServiceWorkerRegister />);
    await Promise.resolve();
    expect(register).toHaveBeenCalledWith('/sw.js');
  });

  it('stays out of the way in development', () => {
    vi.stubEnv('NODE_ENV', 'development');
    render(<ServiceWorkerRegister />);
    expect(register).not.toHaveBeenCalled();
  });
});
