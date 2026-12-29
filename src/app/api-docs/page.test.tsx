// @vitest-environment jsdom
// The API docs quote limits, a price and field names; each is held to the code.
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as convert } from '../api/convert/route';
import { GET as taxCsv } from '../api/tax-csv/route';
import { FREE_DAILY_LIMIT, PAID_DAILY_LIMIT, TAXCSV_DAILY_LIMIT, __resetRateLimits } from '@/lib/rateLimit';
import ApiDocsPage, { metadata } from './page';

const n = (limit: number) => limit.toLocaleString('en-US');
const docs = () => render(<ApiDocsPage />).container.textContent!.replace(/\s+/g, ' ');

beforeEach(() => __resetRateLimits());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('/api-docs', () => {
  it('states the limits the API enforces, on the page and in search results', () => {
    const text = docs();
    expect(text).toContain(`${n(FREE_DAILY_LIMIT)} / day / IP`);
    expect(text).toContain(`${n(PAID_DAILY_LIMIT)} / day / IP`);
    expect(text).toContain(`${n(TAXCSV_DAILY_LIMIT)} requests/day/IP`);
    for (const description of [metadata.description, metadata.openGraph?.description]) {
      expect(description).toContain(`${n(FREE_DAILY_LIMIT)} requests/day/IP`);
      expect(description).toContain(`${n(PAID_DAILY_LIMIT)}/day`);
    }
  });

  it('shows exactly the fields /api/convert answers with', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json([{ date: '2026-10-08', base: 'USD', quote: 'HKD', rate: 7.8 }])));
    const res = await convert(new Request('http://localhost/api/convert?from=USD&to=HKD&amount=100'));
    expect(res.status).toBe(200);
    const example = docs().match(/amount=100" (\{.*?\})/)![1];
    expect(Object.keys(await res.json()).sort()).toEqual(Object.keys(JSON.parse(example)).sort());
  });

  it('names the first tax year the API serves', async () => {
    const first = Number(docs().match(/historical years \((\d{4})\+\)/)![1]);
    const year = (y: number) => taxCsv(new Request(`http://localhost/api/tax-csv?base=USD&year=${y}`));
    expect((await year(first - 1)).status).toBe(400); // not served at all
    expect((await year(first)).status).not.toBe(400); // served, with a key
  });
});
