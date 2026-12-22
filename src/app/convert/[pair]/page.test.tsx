// The SEO landing page: the rate it prints, its fallbacks and its metadata.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ConvertPairPage, { generateMetadata } from './page';

vi.mock('@/components/AffiliateLinks', () => ({ default: () => null }));
vi.mock('next/navigation', () => ({
  notFound: () => { throw new Error('NOT_FOUND'); },
}));

afterEach(() => vi.unstubAllGlobals());

const params = (pair: string) => ({ params: Promise.resolve({ pair }) });
const html = async (pair: string) => renderToStaticMarkup(await ConvertPairPage(params(pair)));

const FRANKFURTER = [
  { date: '2026-12-18', base: 'USD', quote: 'EUR', rate: 0.9 },
  { date: '2026-12-18', base: 'USD', quote: 'JPY', rate: 155.5 },
];
const upstream = ({ frankfurter, mirror }: { frankfurter?: unknown; mirror?: unknown }) => {
  const fetchMock = vi.fn(async (url: string) => {
    const body = url.startsWith('https://api.frankfurter.dev/') ? frankfurter : mirror;
    return body === undefined ? new Response('', { status: 503 }) : Response.json(body);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

describe('/convert/[pair]', () => {
  it('prints the rate, the amount table and the fixing date', async () => {
    const fetchMock = upstream({ frankfurter: FRANKFURTER });
    const page = await html('usd-to-jpy');
    expect(page).toContain('1 USD = <strong>155.50</strong> JPY');
    expect(page).toContain('<td>1,000</td><td>155,500.00</td>');
    expect(page).toContain('Rates as of 2026-12-18');
    expect(page).toContain('href="/convert/jpy-to-usd"');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to the mirror when Frankfurter is down or lacks the pair', async () => {
    const mirror = { date: '2026-12-20', usd: { eur: 0.91, doge: 7.25 } };
    upstream({ mirror });
    expect(await html('usd-to-eur')).toContain('<strong>0.91</strong>');
    upstream({ frankfurter: FRANKFURTER, mirror });
    expect(await html('usd-to-doge')).toContain('<strong>7.25</strong>');
  });

  it('says the rate is unavailable instead of printing a number', async () => {
    upstream({});
    const page = await html('usd-to-eur');
    expect(page).toContain('temporarily unavailable');
    expect(page).not.toContain('<table');
  });

  it('answers 404 for a slug that is not a pair, without calling upstream', async () => {
    const fetchMock = upstream({ frankfurter: FRANKFURTER });
    await expect(html('usd-to-usd')).rejects.toThrow('NOT_FOUND');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('metadata carries the rate and one canonical per pair, whatever the case', async () => {
    upstream({ frankfurter: FRANKFURTER });
    const meta = await generateMetadata(params('USD-to-EUR'));
    expect(meta.title).toBe('USD to EUR — Convert USD/EUR | Money Rate');
    expect(meta.description).toContain('1 USD = 0.90 EUR');
    expect(meta.alternates?.canonical).toBe('/convert/usd-to-eur');
  });

  it('metadata omits the number when no source answers', async () => {
    upstream({});
    expect((await generateMetadata(params('usd-to-eur'))).description).not.toContain('1 USD =');
  });

  // The page is persisted (ISR → NEXT_INC_CACHE_KV): the stored HTML must name
  // the provider that answered, or two providers blend in one store.
  it('credits the provider that supplied the rate', async () => {
    const mirror = { date: '2026-12-20', usd: { eur: 0.91, doge: 7.25 } };
    upstream({ frankfurter: FRANKFURTER, mirror });
    const primary = await html('usd-to-eur');
    expect(primary).toContain('data-rate-source="frankfurter"');
    expect(primary).toContain('via Frankfurter');

    // Frankfurter up but lacking the pair, then Frankfurter down.
    const lacking = await html('usd-to-doge');
    upstream({ mirror });
    for (const page of [lacking, await html('usd-to-eur')]) {
      expect(page).toContain('data-rate-source="currency-api"');
      expect(page).toContain('via fawazahmed0 currency-api');
      expect(page).not.toContain('via Frankfurter');
    }
  });
});
