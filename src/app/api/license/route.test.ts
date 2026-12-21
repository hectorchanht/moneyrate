import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';
import { VERIFY_DAILY_LIMIT } from '@/lib/license';
import { __resetRateLimits } from '@/lib/rateLimit';

// Keys are unique per test: the license cache is module state with no reset.
const check = async (key: string, ip = '1.2.3.4') =>
  (
    await GET(
      new Request(`http://localhost/api/license?key=${encodeURIComponent(key)}`, {
        headers: { 'x-forwarded-for': ip },
      })
    )
  ).json();

const gumroad = (payload: unknown) => {
  const mock = vi.fn(async () => ({ json: async () => payload }));
  vi.stubGlobal('fetch', mock);
  return mock;
};
const GENUINE = { success: true, purchase: { refunded: false, chargebacked: false } };

describe('GET /api/license', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-15T12:00:00Z') });
    vi.stubEnv('GUMROAD_ACCESS_TOKEN', 't');
    vi.stubEnv('GUMROAD_PRODUCT_PERMALINK', 'p');
    vi.stubEnv('TESTER_UNLOCK_CODE', 'TEST-UNLOCK-CODE-XYZ');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    __resetRateLimits();
  });

  it('answers invalid for a blank key without calling Gumroad', async () => {
    const mock = gumroad(GENUINE);
    expect(await check('  ')).toEqual({ valid: false, tester: false });
    expect(mock).not.toHaveBeenCalled();
  });

  it('keeps a customer key and the tester key apart', async () => {
    gumroad(GENUINE);
    expect(await check('customer')).toEqual({ valid: true, tester: false });
    expect(await check('test-unlock-code-xyz')).toEqual({ valid: true, tester: true });
  });

  it.each([
    ['refunded', { refunded: true }],
    ['charged back', { chargebacked: true }],
  ])('refuses a key that was %s', async (name, purchase) => {
    gumroad({ success: true, purchase });
    expect((await check(`refused-${name}`)).valid).toBe(false);
  });

  it('caches a verdict for an hour, then asks Gumroad again', async () => {
    const genuine = gumroad(GENUINE);
    await check('cached');
    await check('cached');
    expect(genuine).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date('2026-06-15T13:00:01Z'));
    gumroad({ success: true, purchase: { refunded: true } });
    expect((await check('cached')).valid).toBe(false);
  });

  it('caps Gumroad lookups per IP, while cached keys keep working', async () => {
    const mock = gumroad(GENUINE);
    for (let i = 0; i < VERIFY_DAILY_LIMIT; i++) await check(`budget-${i}`);
    expect((await check('budget-over')).valid).toBe(false);
    expect(mock).toHaveBeenCalledTimes(VERIFY_DAILY_LIMIT);
    expect((await check('budget-0')).valid).toBe(true);
    // Refusal over budget is not cached as a verdict on the key.
    expect((await check('budget-over', '9.9.9.9')).valid).toBe(true);
  });

  // KNOWN BUG: verifyGumroadLicense returns false for a network error and the
  // caller caches it, so one Gumroad blip locks a paying customer out for 1h.
  // `it.fails` turns red once this is fixed: change it to `it` then.
  it.fails('BUG: a Gumroad outage is not cached as an invalid key', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down'); }));
    await check('outage');
    gumroad(GENUINE);
    expect((await check('outage')).valid).toBe(true);
  });
});
