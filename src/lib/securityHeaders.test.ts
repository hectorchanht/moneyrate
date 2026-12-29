import { afterEach, describe, expect, it, vi } from 'vitest';
import { getCurrencyRateApiUrls } from './api';

// The browser enforces the CSP, so a missing host fails without any error in our
// code: Frankfurter was once absent from connect-src and every visitor silently
// got the fallback source. Every host the client calls is held to the policy here.

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

const load = async (nodeEnv = 'production') => {
  vi.resetModules();
  vi.stubEnv('NODE_ENV', nodeEnv);
  const { default: config } = await import('../../next.config.mjs');
  const rules: { source: string; headers: { key: string; value: string }[] }[] = await config.headers();
  const headers = Object.fromEntries(rules.find((r) => r.source === '/:path*')!.headers.map((h) => [h.key, h.value]));
  const csp = Object.fromEntries(
    headers['Content-Security-Policy'].split('; ').map((d) => [d.split(' ')[0], d.split(' ').slice(1)])
  ) as Record<string, string[]>;
  return { headers, csp };
};

const allows = (sources: string[], url: string) => {
  const { origin, protocol, hostname } = new URL(url);
  return sources.some((s) =>
    s.includes('://*.') ? protocol === 'https:' && hostname.endsWith(s.split('*')[1]) : s === origin
  );
};

describe('Content-Security-Policy', () => {
  it.each([
    ['latest rates', getCurrencyRateApiUrls({ baseCurrencyCode: 'usd' })],
    ['a past day', getCurrencyRateApiUrls({ baseCurrencyCode: 'usd', date: '2024-07-10' })],
    ['the currency list', getCurrencyRateApiUrls({})],
  ])('lets the browser reach every source of %s', async (_name, urls) => {
    const { csp } = await load();
    expect(urls).toHaveLength(3);
    expect(urls.filter((u) => !allows(csp['connect-src'], u))).toEqual([]);
  });

  it('refuses a host nobody listed', async () => {
    const { csp } = await load();
    expect(allows(csp['connect-src'], 'https://evil.example/x')).toBe(false);
    expect(allows(csp['connect-src'], 'https://currency-api.pages.dev.evil.example/x')).toBe(false);
  });

  it('lets PostHog, Clarity and the Cloudflare beacon load and report', async () => {
    const { csp } = await load();
    for (const url of ['https://us.i.posthog.com', 'https://us-assets.i.posthog.com', 'https://www.clarity.ms']) {
      expect(allows(csp['script-src'], url), `script ${url}`).toBe(true);
      expect(allows(csp['connect-src'], url), `connect ${url}`).toBe(true);
    }
    expect(allows(csp['script-src'], 'https://static.cloudflareinsights.com')).toBe(true);
    expect(allows(csp['connect-src'], 'https://cloudflareinsights.com')).toBe(true);
  });

  it('allows eval in development only', async () => {
    expect((await load('production')).csp['script-src']).not.toContain("'unsafe-eval'");
    expect((await load('development')).csp['script-src']).toContain("'unsafe-eval'");
  });
});

it('every path is sent with HTTPS-only, no sniffing and no plugins', async () => {
  const { headers, csp } = await load();
  expect(headers['X-Content-Type-Options']).toBe('nosniff');
  expect(Number(headers['Strict-Transport-Security'].match(/max-age=(\d+)/)?.[1])).toBeGreaterThanOrEqual(31536000);
  expect(csp['object-src']).toEqual(["'none'"]);
  expect(csp['default-src']).toEqual(["'self'"]);
});
