import AffiliateLinks from '@/components/AffiliateLinks';
import { getCurrencyRateApiUrls, normalizeRateResponse, rateSourceOf, type RateSource } from '@/lib/api';
import { POPULAR_PAIRS, pairSlug, parsePair } from '@/lib/pairs';
import { ReverseSvg } from '@/lib/svgs';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

export const revalidate = 3600; // ISR: refresh rates hourly

// Server-side rate lookup over the same source order the client uses
// (Frankfurter v2 primary -> currency-api fallbacks). Responses are run
// through normalizeRateResponse so every source yields the table shape
// ({date, [base]: {[quote]: rate}}); the date and the provider that answered
// ride along for the rate-source line under the rate. This page is persisted
// (ISR, NEXT_INC_CACHE_KV), so the HTML must name its own provider.
async function getRate(base: string, target: string): Promise<{ source: RateSource; rate: number; date?: string } | null> {
  for (const url of getCurrencyRateApiUrls({ baseCurrencyCode: base })) {
    const source = rateSourceOf(url);
    if (!source) continue; // never print a rate whose provider is unknown
    try {
      const res = await fetch(url, { next: { revalidate: 3600 } });
      if (!res.ok) continue;
      const data = normalizeRateResponse(url, await res.json()) as
        | (Record<string, Record<string, number>> & { date?: unknown })
        | null;
      const rate = data?.[base]?.[target];
      if (typeof rate === 'number' && Number.isFinite(rate)) {
        return { source, rate, date: typeof data?.date === 'string' ? data.date : undefined };
      }
    } catch {
      // try next url
    }
  }
  return null;
}

const RATE_CREDIT: Record<RateSource, string> = {
  frankfurter: 'Official reference rate via Frankfurter (central banks)',
  'currency-api': 'Reference rate via fawazahmed0 currency-api (backup source)',
};

const fmt = (n: number) =>
  n.toLocaleString('en-US', { maximumFractionDigits: n < 1 ? 6 : 2, minimumFractionDigits: 2 });

export function generateStaticParams() {
  return POPULAR_PAIRS.map(([base, target]) => ({ pair: pairSlug(base, target) }));
}

export async function generateMetadata({ params }: { params: Promise<{ pair: string }> }): Promise<Metadata> {
  const parsed = parsePair((await params).pair);
  if (!parsed) return { title: 'Currency Converter | Money Rate' };
  const B = parsed.base.toUpperCase();
  const T = parsed.target.toUpperCase();
  const rate = (await getRate(parsed.base, parsed.target))?.rate ?? null;
  const title = `${B} to ${T} — Convert ${B}/${T} | Money Rate`;
  const description = rate
    ? `1 ${B} = ${fmt(rate)} ${T}. Live ${B} to ${T} exchange rate, instant converter, and historical chart.`
    : `Convert ${B} to ${T} with live exchange rates, an instant converter, and a historical chart.`;
  const canonical = `/convert/${pairSlug(parsed.base, parsed.target)}`;
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: { title, description, url: canonical, type: 'website' },
    twitter: { card: 'summary', title, description },
  };
}

export default async function ConvertPairPage({ params }: { params: Promise<{ pair: string }> }) {
  const parsed = parsePair((await params).pair);
  if (!parsed) notFound();
  const { base, target } = parsed;
  const B = base.toUpperCase();
  const T = target.toUpperCase();
  const result = await getRate(base, target);
  const rate = result?.rate ?? null;
  const rateDate = result?.date;

  return (
    <main className="max-w-[800px] mx-auto p-4 text-base-content">
      <nav className="text-xs opacity-60 mb-4">
        <Link href="/" className="underline">Home</Link> / {B} to {T}
      </nav>

      {/* Affiliate strip above the fold — same as the homepage. */}
      <AffiliateLinks />

      <h1 className="text-2xl font-semibold mb-2">Convert {B} to {T}</h1>

      {result && rate ? (
        <>
          <p className="text-xl mb-4">1 {B} = <strong>{fmt(rate)}</strong> {T}</p>

          {/* Rate source — official daily fixing, so a small gap vs Google's
              live market rate is expected, not an error. */}
          <p className="text-xs opacity-50 -mt-3 mb-4" data-rate-source={result.source}>
            {`${RATE_CREDIT[result.source]}${rateDate ? ` · Rates as of ${rateDate}` : ''} · ${result.source === 'frankfurter' ? 'Daily fixing' : 'Daily'} — may differ slightly from Google's live market rate`}
          </p>

          <table className="table w-full max-w-[360px] mb-6">
            <thead>
              <tr><th>{B}</th><th>{T}</th></tr>
            </thead>
            <tbody>
              {[1, 10, 100, 1000].map((amt) => (
                <tr key={amt}>
                  <td>{amt.toLocaleString('en-US')}</td>
                  <td>{fmt(rate * amt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <p className="mb-6 opacity-70">Live rate for {B}/{T} is temporarily unavailable.</p>
      )}

      <div className="flex flex-wrap gap-3">
        <Link href={`/?base=${base}&amount=1&show=${base},${target}`} className="btn btn-primary btn-sm btn-circle" aria-label="Open converter" title="Open converter">
          <ReverseSvg className="size-5" />
        </Link>
        <Link href={`/chart?q=${B}-${T}`} className="btn btn-sm">
          View {B}/{T} chart
        </Link>
        <Link href={`/convert/${pairSlug(target, base)}`} className="btn btn-sm">
          {T} to {B}
        </Link>
      </div>

      <section className="mt-8">
        <h2 className="text-sm font-semibold opacity-70 mb-2">Popular conversions</h2>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {POPULAR_PAIRS.map(([b, t]) => (
            <li key={`${b}-${t}`}>
              <Link href={`/convert/${pairSlug(b, t)}`} className="underline opacity-80">
                {b.toUpperCase()} → {t.toUpperCase()}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
