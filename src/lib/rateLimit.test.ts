import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetRateLimits, checkLimit, clientIp } from './rateLimit';

describe('checkLimit', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-15T23:59:00Z') });
    __resetRateLimits();
  });
  afterEach(() => vi.useRealTimers());

  it('allows exactly `limit` calls and counts down', () => {
    expect(checkLimit('a', 2)).toEqual({ allowed: true, remaining: 1 });
    expect(checkLimit('a', 2)).toEqual({ allowed: true, remaining: 0 });
    expect(checkLimit('a', 2)).toEqual({ allowed: false, remaining: 0 });
    expect(checkLimit('b', 2).allowed).toBe(true);
  });

  it('starts afresh at UTC midnight', () => {
    checkLimit('a', 1);
    expect(checkLimit('a', 1).allowed).toBe(false);
    vi.setSystemTime(new Date('2026-06-16T00:00:00Z'));
    expect(checkLimit('a', 1).allowed).toBe(true);
  });
});

describe('clientIp', () => {
  const ip = (headers: Record<string, string>) => clientIp(new Request('http://localhost', { headers }));
  it('takes the first forwarded hop, or "unknown"', () => {
    expect(ip({ 'x-forwarded-for': ' 1.1.1.1 , 2.2.2.2' })).toBe('1.1.1.1');
    expect(ip({})).toBe('unknown');
  });

  // Cloudflare appends the real address to whatever X-Forwarded-For the client
  // sent, so the first hop is the caller's to choose: a new value per request
  // is a new budget for key guessing, signups and the free tier.
  it.fails('BUG: on Cloudflare a client cannot pick its own rate-limit bucket', () => {
    expect(ip({ 'x-forwarded-for': '6.6.6.6, 203.0.113.7', 'cf-connecting-ip': '203.0.113.7' })).toBe('203.0.113.7');
  });
});
