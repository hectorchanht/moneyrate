"use client";

import { useState } from 'react';
import Link from 'next/link';
import { IconButton, Selector, TextInput, ToggleButton } from '@astryxdesign/core';
import AstryxScope from '@/components/AstryxScope';
import { useTranslation } from '@/hooks/useTranslation';
import { BackSvg, CalculatorSvg } from '@/lib/svgs';
import { POPULAR_CURRENCIES, fetchPairRate, tripSplit } from '@/lib/tools';

// Trip budget planner: enter one budget in your home currency, see what it
// becomes in each destination — with and without the card/cash FX fee.
export default function TripPage() {
  const t = useTranslation().tools;
  const [budget, setBudget] = useState('1000');
  const [home, setHome] = useState('USD');
  const [fee, setFee] = useState('2.5');
  const [dests, setDests] = useState<string[]>(['JPY', 'EUR', 'GBP', 'CAD']);
  const [rows, setRows] = useState<{ code: string; amount: number; net: number; feeCost: number }[] | null>(null);
  const [loading, setLoading] = useState(false);

  const toggle = (c: string) =>
    setDests(d => (d.includes(c) ? d.filter(x => x !== c) : [...d, c]));

  const fmt = (n: number) =>
    n.toLocaleString('en-US', { maximumFractionDigits: 2 });

  const calc = async () => {
    const b = parseFloat(budget);
    const f = parseFloat(fee);
    // Guard mirrors the old native `disabled` (Astryx isDisabled is ARIA-only).
    if (!(b > 0) || dests.length === 0 || loading) return;
    setLoading(true);
    const out: { code: string; amount: number; net: number; feeCost: number }[] = [];
    for (const d of dests) {
      if (d === home) continue;
      const rate = await fetchPairRate(home, d);
      if (rate === undefined) continue;
      const amount = b * rate;
      const { net, fee: feeCost } = tripSplit(amount, Number.isFinite(f) ? Math.max(0, f) : 0);
      out.push({ code: d, amount, net, feeCost });
    }
    setRows(out);
    setLoading(false);
  };

  const ok = parseFloat(budget) > 0 && dests.length > 0;

  return (
    <main className="mx-auto max-w-xl px-3 py-4">
      <div className="flex items-center gap-2 mb-4">
        <AstryxScope className="shrink-0">
          <IconButton as={Link} href="/" label="Back" icon={<BackSvg className="size-5" />} variant="ghost" />
        </AstryxScope>
        <h1 className="text-xl font-semibold truncate">{t.tripTitle}</h1>
      </div>

      {/* Mobile: Budget | FX fee on row 1, Home currency full-width on row 2
          (a 3-col squeeze clipped the select to "U:"). sm+: three columns. */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-2">
        <AstryxScope className="min-w-0">
          <TextInput
            label={t.tripBudget}
            value={budget}
            onChange={(v) => setBudget(v)}
            inputMode="decimal"
            controlClassName="tabular-nums"
          />
        </AstryxScope>
        <AstryxScope className="min-w-0 col-span-2 sm:col-span-1">
          <Selector label={t.tripHome} options={[...POPULAR_CURRENCIES]} value={home} onChange={setHome} />
        </AstryxScope>
        <AstryxScope className="min-w-0">
          <TextInput
            label={t.tripFee}
            value={fee}
            onChange={(v) => setFee(v)}
            inputMode="decimal"
            controlClassName="tabular-nums"
          />
        </AstryxScope>
      </div>

      <p className="text-xs opacity-70 mb-1">{t.tripDests}</p>
      <AstryxScope className="mb-3">
        <div className="flex flex-wrap gap-1.5">
          {POPULAR_CURRENCIES.filter(c => c !== home).map(c => (
            <ToggleButton
              key={c}
              label={c}
              size="sm"
              isPressed={dests.includes(c)}
              onPressedChange={() => toggle(c)}
            />
          ))}
        </div>
      </AstryxScope>

      <AstryxScope className="mb-4">
        <IconButton
          variant="primary"
          width="100%"
          label={loading ? t.tripLoading : t.tripCalc}
          tooltip={loading ? t.tripLoading : t.tripCalc}
          icon={<CalculatorSvg className="size-5" />}
          onClick={calc}
          isDisabled={!ok || loading}
        />
      </AstryxScope>

      {rows && (
        rows.length === 0 ? (
          <p className="text-sm opacity-60">{t.tripNoRates}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {rows.map(r => (
              <li key={r.code} className="bg-base-200 rounded px-3 py-2">
                <div className="flex items-baseline justify-between">
                  <span className="font-semibold">{r.code}</span>
                  <span className="text-lg font-bold tabular-nums">{fmt(r.net)}</span>
                </div>
                <div className="flex items-baseline justify-between text-xs opacity-60 tabular-nums">
                  <span>{t.tripBeforeFee}: {fmt(r.amount)}</span>
                  <span>{t.tripFeeCost}: {fmt(r.feeCost)}</span>
                </div>
              </li>
            ))}
          </ul>
        )
      )}
    </main>
  );
}
