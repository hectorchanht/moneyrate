import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isTesterKey, resolveTier, resolveTierDetail, testerHashMatches } from './license';

// Tester unlock (2026-11-30): the fleet tester code is recognised
// in this one verification layer as a never-expiring tester Pro
// key. The code itself is never in source — only its SHA-256 hash
// (a TESTER_UNLOCK_CODE env var can override per deployment).
// These tests pin the contract with a synthetic override code:
// tester resolves paid WITHOUT touching Gumroad, is labelled
// tester (never confused with a real customer), non-code strings
// fall through to the Gumroad path, and clearing the override
// revokes the override code again. The real fleet code is proven
// end-to-end against the live deployment, never written here.
const TEST_CODE = 'TEST-UNLOCK-CODE-XYZ';

function stubGumroadConfig() {
  vi.stubEnv('GUMROAD_PRODUCT_PERMALINK', 'test-permalink');
}

function gumroadFetch(valid: boolean) {
  return vi.fn(async () => ({
    json: async () =>
      valid
        ? { success: true, purchase: { refunded: false, chargebacked: false } }
        : { success: false },
  }));
}

describe('tester unlock key', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('hash comparison matches only the exact (normalised) code', () => {
    const hash = createHash('sha256').update('SYNTHETIC-CODE-1').digest('hex');
    expect(testerHashMatches('SYNTHETIC-CODE-1', hash)).toBe(true);
    expect(testerHashMatches('synthetic-code-1', hash)).toBe(true);
    expect(testerHashMatches('  SYNTHETIC-CODE-1  ', hash)).toBe(true);
    expect(testerHashMatches('SYNTHETIC-CODE-2', hash)).toBe(false);
    expect(testerHashMatches('', hash)).toBe(false);
  });

  it('a non-code string falls through to Gumroad when no override is set', async () => {
    vi.stubEnv('TESTER_UNLOCK_CODE', '');
    expect(isTesterKey(TEST_CODE)).toBe(false);
    stubGumroadConfig();
    const fetchSpy = gumroadFetch(false);
    vi.stubGlobal('fetch', fetchSpy);
    // The same string falls through to the Gumroad path.
    const d = await resolveTierDetail(TEST_CODE, '10.0.0.1');
    expect(d).toEqual({ tier: 'free', tester: false });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('resolves paid as tester without touching Gumroad', async () => {
    vi.stubEnv('TESTER_UNLOCK_CODE', TEST_CODE);
    const fetchSpy = vi.fn(async () => {
      throw new Error('network must not be touched for a tester key');
    });
    vi.stubGlobal('fetch', fetchSpy);
    const d = await resolveTierDetail(TEST_CODE, '10.0.0.2');
    expect(d).toEqual({ tier: 'paid', tester: true });
    expect(fetchSpy).not.toHaveBeenCalled();
    // The legacy wrapper agrees: paid.
    expect(await resolveTier(TEST_CODE, '10.0.0.2')).toBe('paid');
  });

  it('matches case-insensitively and trims whitespace', () => {
    vi.stubEnv('TESTER_UNLOCK_CODE', TEST_CODE);
    expect(isTesterKey(TEST_CODE.toLowerCase())).toBe(true);
    expect(isTesterKey(`  ${TEST_CODE}  `)).toBe(true);
    expect(isTesterKey('TEST-UNLOCK-CODE-XY')).toBe(false);
    expect(isTesterKey('')).toBe(false);
  });

  it('a genuine Gumroad key still resolves paid and is NOT labelled tester', async () => {
    vi.stubEnv('TESTER_UNLOCK_CODE', TEST_CODE);
    stubGumroadConfig();
    vi.stubGlobal('fetch', gumroadFetch(true));
    const d = await resolveTierDetail('REAL-GUMROAD-KEY-1', '10.0.0.3');
    expect(d).toEqual({ tier: 'paid', tester: false });
  });

  it('a junk key stays free and is not labelled tester', async () => {
    vi.stubEnv('TESTER_UNLOCK_CODE', TEST_CODE);
    stubGumroadConfig();
    vi.stubGlobal('fetch', gumroadFetch(false));
    const d = await resolveTierDetail('JUNK-KEY-9', '10.0.0.4');
    expect(d).toEqual({ tier: 'free', tester: false });
  });

  it('revoking the override locks the override code again', async () => {
    vi.stubEnv('TESTER_UNLOCK_CODE', TEST_CODE);
    expect((await resolveTierDetail(TEST_CODE, '10.0.0.5')).tester).toBe(true);
    vi.stubEnv('TESTER_UNLOCK_CODE', '');
    stubGumroadConfig();
    vi.stubGlobal('fetch', gumroadFetch(false));
    const d = await resolveTierDetail(TEST_CODE, '10.0.0.6');
    expect(d).toEqual({ tier: 'free', tester: false });
  });
});

// The Cloudflare Worker has no Gumroad secrets. Without this, every paying customer there is silently 'free'.
describe('Gumroad licence check on a host without secrets', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('verifies a genuine key against the product the Get Pro link sells', async () => {
    vi.stubEnv('GUMROAD_ACCESS_TOKEN', '');
    vi.stubEnv('GUMROAD_PRODUCT_PERMALINK', '');
    const fetchSpy = vi.fn(async (_url: string, _init: { body: URLSearchParams }) => ({
      json: async () => ({ success: true, purchase: { refunded: false, chargebacked: false } }),
    }));
    vi.stubGlobal('fetch', fetchSpy);
    expect(await resolveTier('REAL-KEY-NO-SECRETS', '10.0.0.7')).toBe('paid');
    expect(Object.fromEntries(fetchSpy.mock.calls[0][1].body)).toEqual({
      product_permalink: 'iyywbo',
      license_key: 'REAL-KEY-NO-SECRETS',
    });
  });

  it('the shared core is the byte-identical copy (dawn-studio lib/dawn-tester/v1, frozen)', () => {
    const copy = readFileSync(new URL('./dawn-tester.mjs', import.meta.url));
    expect(createHash('sha256').update(copy).digest('hex')).toBe('eb2fdc228aaade0ce3636a75d2b92e209891ad2a16281509f741fd33e426ad8c');
  });
});
