"use client";

import { useState } from 'react';
import Link from 'next/link';
import { IconButton, Selector, TextInput } from '@astryxdesign/core';
import AstryxScope from '@/components/AstryxScope';
import { useTranslation } from '@/hooks/useTranslation';
import { BackSvg, SearchSvg } from '@/lib/svgs';
import { POPULAR_CURRENCIES, fetchPairRate, spreadPct } from '@/lib/tools';

// Rate compare: paste the rate a money changer / bank offers you
// ("1 {from} = X {to}") and see instantly how far it sits from the market.
export default function ComparePage() {
  const t = useTranslation().tools;
  const [from, setFrom] = useState('HKD');
  const [to, setTo] = useState('JPY');
  const [their, setTheir] = useState('');
  const [result, setResult] = useState<{ market: number; spread: number } | null>(null);
  const [loading, setLoading] = useState(false);

  const fmt = (n: number, dp = 4) =>
    n.toLocaleString('en-US', { maximumFractionDigits: dp });

  const check = async () => {
    const theirRate = parseFloat(their);
    // Guard mirrors the old native `disabled` (Astryx isDisabled is ARIA-only).
    if (!(theirRate > 0) || from === to || loading) return;
    setLoading(true);
    const market = await fetchPairRate(from, to);
    setResult(market === undefined ? null : { market, spread: spreadPct(theirRate, market) });
    setLoading(false);
  };

  const ok = parseFloat(their) > 0 && from !== to;
  const verdict =
    result === null ? null
    : result.spread <= -0.05 ? 'good'
    : result.spread >= 0.05 ? 'bad' : 'ok';

  return (
    <main className="mx-auto max-w-xl px-3 py-4">
      <div className="flex items-center gap-2 mb-4">
        <AstryxScope className="shrink-0">
          <IconButton as={Link} href="/" label="Back" icon={<BackSvg className="size-5" />} variant="ghost" />
        </AstryxScope>
        <h1 className="text-xl font-semibold truncate">{t.compareTitle}</h1>
      </div>

      <div className="grid grid-cols-2 gap-2 mb-2">
        <AstryxScope>
          <Selector label={t.compareFrom} options={[...POPULAR_CURRENCIES]} value={from} onChange={setFrom} />
        </AstryxScope>
        <AstryxScope>
          <Selector label={t.compareTo} options={[...POPULAR_CURRENCIES]} value={to} onChange={setTo} />
        </AstryxScope>
      </div>

      <AstryxScope className="mb-3">
        <TextInput
          label={t.compareTheir.replace('{from}', from).replace('{to}', to)}
          value={their}
          onChange={(v) => setTheir(v)}
          placeholder="19.5"
          inputMode="decimal"
          controlClassName="tabular-nums"
        />
      </AstryxScope>

      <AstryxScope className="mb-4">
        <IconButton
          variant="primary"
          width="100%"
          label={loading ? t.compareLoading : t.compareCheck}
          tooltip={loading ? t.compareLoading : t.compareCheck}
          icon={<SearchSvg className="size-5" />}
          onClick={check}
          isDisabled={!ok || loading}
        />
      </AstryxScope>

      {result && (
        <div className="bg-base-200 rounded px-3 py-3">
          <div className="flex items-baseline justify-between tabular-nums">
            <span className="text-sm opacity-70">{t.compareMarket}</span>
            <span className="font-semibold">1 {from} = {fmt(result.market)} {to}</span>
          </div>
          <div className="flex items-baseline justify-between tabular-nums mt-1">
            <span className="text-sm opacity-70">{t.compareSpread}</span>
            <span className={`font-bold text-lg ${result.spread < 0 ? 'text-success' : result.spread > 0 ? 'text-error' : ''}`}>
              {result.spread >= 0 ? '+' : ''}{result.spread.toFixed(2)}%
            </span>
          </div>
          <p className="text-sm mt-2">
            {verdict === 'good' && <>✅ {t.compareGood.replace('{pct}', Math.abs(result.spread).toFixed(2))}</>}
            {verdict === 'bad' && <>⚠️ {t.compareBad.replace('{pct}', result.spread.toFixed(2))}</>}
            {verdict === 'ok' && <>➖ {t.compareOk}</>}
          </p>
          <p className="text-xs opacity-60 mt-1 tabular-nums">
            {t.comparePer1000
              .replace('{from}', from)
              .replace('{to}', to)
              .replace('{theirs}', fmt(parseFloat(their) * 1000, 2))
              .replace('{market}', fmt(result.market * 1000, 2))}
          </p>
        </div>
      )}
    </main>
  );
}
