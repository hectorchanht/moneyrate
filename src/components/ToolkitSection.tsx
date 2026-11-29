"use client";

import AstryxScope from "@/components/AstryxScope";
import { useAtom } from "jotai";
import { useTranslation } from "@/hooks/useTranslation";
import { currency2DisplayAtom, hapticsAtom } from "@/lib/atoms";
import { vibrate } from "@/lib/fns";
import { BellSvg, DownloadSvg, GlobeSvg, ReverseSvg, TableSvg, XSvg } from "@/lib/svgs";
import { Button, IconButton } from "@astryxdesign/core";
import AlertsSection from "./RateAlerts";

// Cross-border money toolkit — the small "life between currencies" strip
// under the converter (positioning A, 2026-10-09). Moments:
// rate alerts, tax-ready FX averages (downloadable CSV), plus the trip
// planner, rate compare and batch convert tools (added 2026-10-10).
// (A "send money abroad" Wise affiliate button used to sit here — removed
// 2026-11-21 under VOLUNTARY MONEY ONLY; see lib/affiliates.ts.)
// Labels are localized across all 30 locales (same keys as AffiliateLinks)
// so they react to language change.
//
// 2026-10-10: the strip wraps instead of scrolling horizontally — nothing
// here should ever be draggable/scrollable. Rate alerts opens its OWN modal
// (rate_alerts_modal) rendering the shared <AlertsSection/>; no more
// reaching into the currency modal's Settings tab via DOM.
export default function ToolkitSection({ baseCur }: { baseCur: string }) {
  const [haptics] = useAtom(hapticsAtom);
  const [currency2Display] = useAtom(currency2DisplayAtom);
  const i18n = useTranslation();

  const openAlerts = () => {
    vibrate(haptics);
    const modal = document.getElementById("rate_alerts_modal") as HTMLDialogElement | null;
    if (modal && !modal.open) modal.showModal();
  };

  const year = new Date().getFullYear();

  // Each control gets its OWN AstryxScope (control subtrees only — the
  // section label and layout stay native).
  const scopeCls = "shrink-0";
  const linkBtn = {
    variant: "ghost" as const,
    size: "sm" as const,
    isIconOnly: true,
  };

  return (
    <>
      <section
        aria-label={i18n.home.toolkit}
        className="mb-2 mt-1 flex flex-wrap items-center gap-2 px-0.5 py-1"
      >
        <span className="text-[9px] uppercase tracking-wider opacity-40 shrink-0">{i18n.home.toolkit}</span>
        <AstryxScope className={scopeCls}>
          <IconButton label={i18n.home.toolkitAlerts} tooltip={i18n.home.toolkitAlerts} variant="ghost" size="sm" icon={<BellSvg className="size-4" />} onClick={openAlerts} />
        </AstryxScope>
        <AstryxScope className={scopeCls}>
          <Button {...linkBtn} label={i18n.home.toolkitTax} tooltip={i18n.home.toolkitTax} icon={<DownloadSvg className="size-4" />} href={`/api/tax-csv?base=${encodeURIComponent(baseCur.toUpperCase())}&year=${year}`} />
        </AstryxScope>
        <AstryxScope className={scopeCls}>
          <Button {...linkBtn} label={i18n.home.toolkitTrip} tooltip={i18n.home.toolkitTrip} icon={<GlobeSvg className="size-4" />} href="/trip" />
        </AstryxScope>
        <AstryxScope className={scopeCls}>
          <Button {...linkBtn} label={i18n.home.toolkitCompare} tooltip={i18n.home.toolkitCompare} icon={<ReverseSvg className="size-4" />} href="/compare" />
        </AstryxScope>
        <AstryxScope className={scopeCls}>
          <Button {...linkBtn} label={i18n.home.toolkitBatch} tooltip={i18n.home.toolkitBatch} icon={<TableSvg className="size-4" />} href="/batch" />
        </AstryxScope>
      </section>

      <dialog id="rate_alerts_modal" className="modal" aria-label={i18n.settings.rateAlerts}>
        <div className="modal-box max-w-[460px] p-4">
          <form method="dialog">
            <AstryxScope className="absolute right-2 top-2 z-10">
              <IconButton type="submit" label="Close" variant="ghost" size="sm" icon={<XSvg className="size-4" />} />
            </AstryxScope>
          </form>
          <AlertsSection currencies={currency2Display} baseCur={baseCur} />
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
