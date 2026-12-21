import { describe, expect, it } from 'vitest';
import robots from './robots';
import sitemap from './sitemap';
import { parsePair, SITE_URL } from '@/lib/pairs';

describe('sitemap', () => {
  const urls = sitemap().map(e => e.url);

  it('lists each page once, on the canonical host', () => {
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls.every(u => u === SITE_URL || u.startsWith(`${SITE_URL}/`))).toBe(true);
    expect(urls).toContain(`${SITE_URL}/convert/usd-to-eur`);
  });

  it('lists only pair slugs the /convert page accepts', () => {
    const slugs = urls.filter(u => u.includes('/convert/')).map(u => u.split('/convert/')[1]);
    expect(slugs.length).toBeGreaterThan(50);
    expect(slugs.filter(s => !parsePair(s))).toEqual([]);
  });

  it('is announced by a robots.txt that allows crawling', () => {
    expect(robots()).toEqual({ rules: { userAgent: '*', allow: '/' }, sitemap: `${SITE_URL}/sitemap.xml` });
  });
});
