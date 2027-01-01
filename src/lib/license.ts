// Server-only: Gumroad license verification, shared by /api/convert,
// /api/license and /embed. One module-level cache per server instance.
import { GUMROAD_PRO_URL } from './affiliates';
import { checkLimit } from './rateLimit';

const LICENSE_CACHE_TTL_MS = 60 * 60 * 1000;
const LICENSE_CACHE_MAX = 5000;
const licenseCache = new Map<string, { valid: boolean; exp: number }>();

// Per-IP daily budget for Gumroad verification attempts — without this,
// random keys burn unlimited Gumroad API calls before any rate limit runs.
export const VERIFY_DAILY_LIMIT = 10;

// The product is the public permalink in the "Get Pro" link, and Gumroad's verify endpoint needs no access
// token, so a host needs no Gumroad secret. GUMROAD_PRODUCT_PERMALINK still overrides the product.
export async function verifyGumroadLicense(key: string): Promise<boolean> {
  const permalink = process.env.GUMROAD_PRODUCT_PERMALINK || GUMROAD_PRO_URL.split('/').pop()!;
  if (!key) return false;
  try {
    const res = await fetch('https://api.gumroad.com/v2/licenses/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        product_permalink: permalink,
        license_key: key,
      }),
    });
    const json = await res.json();
    const p = json?.purchase;
    return json?.success === true && p?.refunded !== true && p?.chargebacked !== true;
  } catch {
    return false;
  }
}

// Tester unlock (2026-11-30 — Dawn canon: one fleet-wide tester
// code unlocks every paid surface while there are no real players
// yet). The tester code is recognised HERE, in the one verification
// layer every paid surface shares (/api/convert, /api/license,
// /api/tax-csv, /embed), as a never-expiring tester Pro key. The
// code itself is never written into this (public) source: only its
// SHA-256 hash is, and the comparison runs on hashes. Setting the
// TESTER_UNLOCK_CODE env var on a deployment overrides the hash
// with a plaintext code for that deployment (rotation without a
// code change); revocation is removing the override / rotating
// the hash and redeploying — and in the app, removing the key from
// Settings locks Pro again on the spot. A tester key never touches
// Gumroad — no verify-budget burn, no key minted on Gumroad's
// side — and callers label its traffic 'tester' rather than
// 'paid', so tester use stays separable from real customers in
// logs and analytics.
import { createHash, timingSafeEqual } from 'node:crypto';

// SHA-256 of the fleet tester code (trimmed + uppercased form).
const TESTER_CODE_SHA256 = '565322e5a551ec75203e64873e0c2452eac51dd6aacef20e736216abe23508f5';

export function testerHashMatches(key: string, hashHex: string): boolean {
  if (!key) return false;
  const digest = createHash('sha256').update(key.trim().toUpperCase()).digest();
  const expected = Buffer.from(hashHex, 'hex');
  return digest.length === expected.length && timingSafeEqual(digest, expected);
}

export function isTesterKey(key: string): boolean {
  if (!key) return false;
  const override = (process.env.TESTER_UNLOCK_CODE || '').trim();
  if (override) return key.trim().toUpperCase() === override.toUpperCase();
  return testerHashMatches(key, TESTER_CODE_SHA256);
}

export interface TierDetail {
  tier: 'free' | 'paid';
  tester: boolean;
}

export async function resolveTierDetail(licenseKey: string, ip: string): Promise<TierDetail> {
  if (!licenseKey) return { tier: 'free', tester: false };
  if (isTesterKey(licenseKey)) return { tier: 'paid', tester: true };
  return { tier: await resolveGumroadTier(licenseKey, ip), tester: false };
}

// 'paid' only with a valid Gumroad license key (or the tester key
// above); anything else falls back to 'free' silently. Results
// cached 1h/key; verification attempts are per-IP budgeted so junk
// keys can't burn the Gumroad API quota freely.
export async function resolveTier(licenseKey: string, ip: string): Promise<'free' | 'paid'> {
  return (await resolveTierDetail(licenseKey, ip)).tier;
}

async function resolveGumroadTier(licenseKey: string, ip: string): Promise<'free' | 'paid'> {
  const cached = licenseCache.get(licenseKey);
  if (cached && Date.now() <= cached.exp) {
    return cached.valid ? 'paid' : 'free';
  }
  const vb = checkLimit('verify:' + ip, VERIFY_DAILY_LIMIT);
  if (!vb.allowed) return 'free';
  const valid = await verifyGumroadLicense(licenseKey);
  if (licenseCache.size >= LICENSE_CACHE_MAX) licenseCache.clear();
  // set() overwrites any stale entry for this key.
  licenseCache.set(licenseKey, { valid, exp: Date.now() + LICENSE_CACHE_TTL_MS });
  return valid ? 'paid' : 'free';
}
