import { describe, expect, it } from 'vitest';
import { POPULAR_PAIRS, pairSlug, parsePair } from './pairs';

describe('parsePair', () => {
  it('parses a slug, ignoring case', () => {
    expect(parsePair('USD-to-eur')).toEqual({ base: 'usd', target: 'eur' });
  });
  it.each(['usd-eur', 'usd-to-usd', 'u-to-eur', 'usd-to-', 'usd-to-eur-x', '../usd-to-eur', ''])(
    'rejects %j',
    (slug) => expect(parsePair(slug)).toBeNull()
  );
});

describe('POPULAR_PAIRS (sitemap and landing pages)', () => {
  it('every pair makes a unique slug its own page can parse', () => {
    const slugs = POPULAR_PAIRS.map(([b, t]) => pairSlug(b, t));
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const [i, [base, target]] of POPULAR_PAIRS.entries()) {
      expect(parsePair(slugs[i])).toEqual({ base, target });
    }
  });
});
