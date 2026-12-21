import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

const RATES: Record<string, Record<string, number>> = {
  usd: { cad: 1.36, btc: 0.0000125 },
  eur: { usd: 1.1 },
};
const upstream = () =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown) => {
      const base = String(input).split('/').pop()!.replace('.json', '');
      return RATES[base]
        ? { ok: true, json: async () => ({ date: '2026-06-15', [base]: RATES[base] }) }
        : { ok: false, json: async () => ({}) };
    })
  );
const embed = async (qs: string) => {
  const res = await GET(new Request(`http://localhost/embed${qs}`));
  return { res, html: await res.text() };
};

describe('GET /embed', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('renders the converted amount as a standalone, cacheable HTML page', async () => {
    upstream();
    const { res, html } = await embed('?base=USD&target=CAD&amount=1000');
    expect(res.headers.get('Content-Type')).toMatch(/text\/html/);
    expect(res.headers.get('Cache-Control')).toContain('max-age=3600');
    expect(html).toContain('1,000.00 USD =');
    expect(html).toContain('1,360.00 CAD');
    expect(html).toContain('2026-06-15');
  });

  it.each(['0', '-5', 'abc', '1e16'])('falls back to amount 1 for %s', async (amount) => {
    upstream();
    expect((await embed(`?amount=${amount}`)).html).toContain('1.36 CAD');
  });

  it('never reflects markup from the query', async () => {
    upstream();
    const evil = encodeURIComponent('<script>alert(1)</script>');
    const { html } = await embed(`?base=${evil}&target=${evil}&amount=${evil}&key=${evil}`);
    expect(html).not.toContain('<script');
    expect(html).toContain('USD to CAD');
  });

  it('swaps in another target when base and target match', async () => {
    upstream();
    expect((await embed('?base=usd&target=usd')).html).toContain('USD to CAD');
    expect((await embed('?base=eur&target=eur')).html).toContain('EUR to USD');
  });

  it('says so when no provider has the rate', async () => {
    upstream();
    const { res, html } = await embed('?base=zzz&target=usd');
    expect(res.status).toBe(200);
    expect(html).toContain('Rate unavailable');
    expect(html).not.toContain('NaN');
  });

  it('drops the branding for a Pro key only', async () => {
    upstream();
    vi.stubEnv('TESTER_UNLOCK_CODE', 'TEST-UNLOCK-CODE-XYZ');
    expect((await embed('')).html).toContain('Powered by');
    expect((await embed('?key=junk')).html).toContain('Powered by');
    expect((await embed('?key=TEST-UNLOCK-CODE-XYZ')).html).not.toContain('Powered by');
  });
});
