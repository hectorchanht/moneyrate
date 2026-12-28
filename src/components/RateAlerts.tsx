"use client";

// Rate-alert UI — extracted from CurrencyListModal.tsx 2026-10-10 so the
// toolkit's Rate alerts button can open its OWN modal instead of reaching
// into the currency modal's Settings tab via DOM. Single source of truth:
// both the currency modal's Settings tab and the toolkit modal render
// <AlertsSection/>, so the Push/Email alert forms stay in sync.
import AstryxScope from '@/components/AstryxScope';
import { Button, IconButton, SegmentedControl, SegmentedControlItem, Selector, Tab, TabList, TextInput } from '@astryxdesign/core';
import { useAtom } from 'jotai';
import React, { useEffect, useState } from 'react';
import { useTranslation } from '@/hooks/useTranslation';
import { track } from '@/lib/analytics';
import { hapticsAtom, proAtom, rateAlertsAtom } from '@/lib/atoms';
import { isSupporter } from '@/lib/affiliates';
import { vibrate } from '@/lib/fns';
import { BellSvg, CrossSvg, MailSvg, ReverseSvg, TargetSvg, TrendDownSvg, TrendUpSvg } from '@/lib/svgs';
import { AlertDirection, AlertKind, RateAlert } from '@/lib/types';

const FREE_ALERT_LIMIT = 3;
// Supporter unlock (2026-10-10): verified tip-jar tippers (isSupporter(),
// localStorage "dawn_supporter") get a raised cap — a goodwill unlock,
// client-side only. Pro (license key) stays unlimited; the free plan stays
// at 3. No currently-free feature was limited to make room for this.
const SUPPORTER_ALERT_LIMIT = 10;

const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Alert target form shared by the Push and Email tabs: From / To / Target /
// direction picker + submit. One component so both tabs always look and
// behave the same (unified 2026-10-09 — previously two stacked sections
// with duplicated forms).
interface AlertTargetFormProps {
  currencies: string[];
  from: string;
  to: string;
  target: string;
  direction: AlertDirection;
  setFrom: (c: string) => void;
  setTo: (c: string) => void;
  setTarget: (s: string) => void;
  setDirection: (d: AlertDirection) => void;
  submitLabel: React.ReactNode;
  submitDisabled: boolean;
  onSubmit: () => void;
  // Push tab only: 'target' hits a rate level, 'pct' fires on a 24h % move.
  // Defaults to 'target' (the Email tab never passes a kind).
  kind?: AlertKind;
}

// Icon direction picker — trend arrows instead of text-only buttons.
// Labels are overridable: the % move alert uses Rises/Falls instead of
// Above/Below. Astryx SegmentedControl (radio-group semantics, matching
// the original role="radiogroup" + role="radio" buttons); item labels are
// visually hidden so only the trend icons show, exactly as before.
// Renders WITHOUT its own AstryxScope — the caller (AlertTargetForm)
// provides the scope for the whole form.
const DirectionPicker: React.FC<{
  direction: AlertDirection;
  setDirection: (d: AlertDirection) => void;
  aboveLabel?: string;
  belowLabel?: string;
}> = ({ direction, setDirection, aboveLabel, belowLabel }) => {
  const [haptics] = useAtom(hapticsAtom);
  const t = useTranslation();
  const up = aboveLabel ?? t.settings.alertAbove;
  const down = belowLabel ?? t.settings.alertBelow;
  return (
    <SegmentedControl
      className="flex-1"
      layout="fill"
      label={`${up} / ${down}`}
      value={direction}
      onChange={(v) => { vibrate(haptics); setDirection(v as AlertDirection); }}
    >
      <SegmentedControlItem value="above" label={up} isLabelHidden icon={<TrendUpSvg className="size-4 shrink-0" />} />
      <SegmentedControlItem value="below" label={down} isLabelHidden icon={<TrendDownSvg className="size-4 shrink-0" />} />
    </SegmentedControl>
  );
};

const AlertTargetForm: React.FC<AlertTargetFormProps> = ({
  currencies, from, to, target, direction,
  setFrom, setTo, setTarget, setDirection,
  submitLabel, submitDisabled, onSubmit, kind = 'target',
}) => {
  const t = useTranslation();
  const isPct = kind === 'pct';
  const submitName = typeof submitLabel === 'string' ? submitLabel : 'Add alert';
  const targetLabel = isPct ? t.settings.alertPctThreshold : t.settings.alertTarget;
  // Currency codes are stored lowercase; Selector option objects keep the
  // VALUE exactly as stored while the LABEL shows the uppercase code —
  // the original <select> did the same (value={c}, text uppercase), and
  // code-only labels avoid the half-width truncation seen live 2026-10-08.
  const options = currencies.map(c => ({ value: c, label: c.toUpperCase() }));
  return (
    <AstryxScope>
      <div className="grid grid-cols-2 gap-2 mb-2">
        <Selector
          label={t.settings.alertFrom}
          options={options}
          value={from}
          onChange={(v) => { if (v) setFrom(v); }}
          width="100%"
        />
        <Selector
          label={t.settings.alertTo}
          options={options}
          value={to}
          onChange={(v) => { if (v) setTo(v); }}
          width="100%"
        />
      </div>
      {/* TextInput (not NumberInput): the target state is a string so
          intermediate typing states survive untouched, exactly as the
          native number input allowed; inputMode keeps the decimal
          keypad on mobile and validation stays in the submit handlers
          (parseFloat > 0), as before. */}
      <TextInput
        label={targetLabel}
        inputMode="decimal"
        placeholder={isPct ? '3' : '160'}
        value={target}
        onChange={(v) => setTarget(v)}
        width="100%"
        containerClassName="mb-2"
      />
      <div className="flex gap-2 mb-2">
        <DirectionPicker
          direction={direction}
          setDirection={setDirection}
          aboveLabel={isPct ? t.settings.alertRises : undefined}
          belowLabel={isPct ? t.settings.alertFalls : undefined}
        />
        {/* Astryx isDisabled is ARIA-only, so the disabled outcome is
            also guarded in the click handler. */}
        <Button
          className="flex-1"
          label={submitName}
          tooltip={submitName}
          variant="primary"
          isIconOnly
          icon={<BellSvg className="size-5 shrink-0" />}
          isDisabled={submitDisabled}
          onClick={() => { if (submitDisabled) return; onSubmit(); }}
        />
      </div>
    </AstryxScope>
  );
};

// Push (device-notification) alerts tab. Alerts are evaluated in page.tsx
// whenever fresh rates arrive; this component is CRUD + permission only.
// Free plan cap on rate alerts; supporters get 10; Pro (license key in
// Settings) is unlimited.
const PushAlertsTab: React.FC<{ currencies: string[]; baseCur: string }> = ({ currencies, baseCur }) => {
  const [alerts, setAlerts] = useAtom(rateAlertsAtom);
  const [haptics] = useAtom(hapticsAtom);
  const [pro] = useAtom(proAtom);
  const [capHit, setCapHit] = useState(false);
  // Read on mount (not during render) so SSR/hydration always starts from
  // the free-plan copy — same pattern as AffiliateLinks' dismissed flag.
  const [supporter, setSupporter] = useState(false);
  useEffect(() => { setSupporter(isSupporter()); }, []);
  const alertLimit = supporter ? SUPPORTER_ALERT_LIMIT : FREE_ALERT_LIMIT;
  const t = useTranslation();
  const [from, setFrom] = useState(baseCur);
  const [to, setTo] = useState(currencies.find(c => c !== baseCur) ?? '');
  const [target, setTarget] = useState('');
  const [direction, setDirection] = useState<AlertDirection>('above');
  const [kind, setKind] = useState<AlertKind>('target');
  // Also read on mount: the server has no Notification API, so reading it during
  // render drew the enable button on the client only (React #418 on every load).
  const [perm, setPerm] = useState<string>('unsupported');
  useEffect(() => { if (typeof Notification !== 'undefined') setPerm(Notification.permission); }, []);

  const addAlert = () => {
    const targetNum = parseFloat(target);
    if (!from || !to || from === to || !(targetNum > 0)) return;
    if (!pro && alerts.length >= alertLimit) { setCapHit(true); vibrate(haptics); return; }
    vibrate(haptics);
    const alert: RateAlert = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      from, to, target: targetNum, direction, kind,
      triggered: false, createdAt: Date.now(),
    };
    setAlerts(prev => [...prev, alert]);
    setTarget('');
    track('rate_alert_created', { from, to, direction, kind, via: 'push' });
  };

  const requestPermission = async () => {
    try {
      const p = await Notification.requestPermission();
      setPerm(p);
      vibrate(haptics);
    } catch { /* Notification API unsupported */ }
  };

  const canAdd = parseFloat(target) > 0 && !!from && !!to && from !== to;

  return (
    <div>
      {perm !== 'granted' && perm !== 'unsupported' && (
        <AstryxScope className="mb-2">
          <Button
            label={`${t.settings.alertEnableNotifications}${perm === 'denied' ? ' (blocked — allow in browser settings)' : ''}`}
            variant="secondary"
            width="100%"
            onClick={requestPermission}
          />
        </AstryxScope>
      )}

      {/* Alert kind: target rate vs 24h % move. Email alerts stay target-only —
          the server cron has no 24h-ago rates to compare against. */}
      <AstryxScope className="w-full mb-2">
        <SegmentedControl
          layout="fill"
          label={`${t.settings.alertKindTarget} / ${t.settings.alertKindPct}`}
          value={kind}
          onChange={(v) => { vibrate(haptics); setKind(v as AlertKind); }}
        >
          <SegmentedControlItem value="target" label={t.settings.alertKindTarget} isLabelHidden icon={<TargetSvg className="size-4 shrink-0" />} />
          <SegmentedControlItem value="pct" label={t.settings.alertKindPct} isLabelHidden icon={<TrendUpSvg className="size-4 shrink-0" />} />
        </SegmentedControl>
      </AstryxScope>

      <AlertTargetForm
        currencies={currencies}
        from={from} to={to} target={target} direction={direction}
        setFrom={setFrom} setTo={setTo} setTarget={setTarget} setDirection={setDirection}
        submitLabel={t.settings.alertAdd}
        submitDisabled={!canAdd}
        onSubmit={addAlert}
        kind={kind}
      />

      {!pro && (
        <p className="text-xs opacity-60 mb-2">
          {capHit
            ? <>{supporter ? 'Supporter plan' : 'Free plan'} allows {alertLimit} alerts — <a href="/api-docs#pro" className="link">go Pro</a> for unlimited.</>
            : <>{supporter ? 'Supporter plan' : 'Free plan'}: {alertLimit} alerts · <a href="/api-docs#pro" className="link">Pro</a> for unlimited</>}
        </p>
      )}
      {alerts.length === 0 ? (
        <p className="text-xs opacity-50 mb-1">{t.settings.alertNoAlerts}</p>
      ) : (
        <ul className="flex flex-col gap-1 mb-1">
          {alerts.map(a => (
            <li key={a.id} className="flex items-center gap-2 text-sm bg-base-200 rounded px-2 py-1.5">
              <span className="flex-1 tabular-nums">
                {(a.kind ?? 'target') === 'pct' ? (
                  <>{a.from.toUpperCase()}→{a.to.toUpperCase()} {a.direction === 'above' ? '↗' : '↘'} {a.direction === 'above' ? '≥' : '≤'}{a.target}%</>
                ) : (
                  <>1 {a.from.toUpperCase()} {a.direction === 'above' ? '≥' : '≤'} {a.target} {a.to.toUpperCase()}</>
                )}
                {/* Triggered badge stays native: it is an inline display
                    badge inside a text row, not a control. */}
                {a.triggered && <span className="badge badge-success badge-sm ml-2">{t.settings.alertTriggered}</span>}
              </span>
              {a.triggered && (
                <AstryxScope className="shrink-0">
                  <IconButton label={t.settings.alertRearm} tooltip={t.settings.alertRearm} variant="ghost" size="sm" icon={<ReverseSvg className="size-4" />} onClick={() => { vibrate(haptics); setAlerts(prev => prev.map(x => x.id === a.id ? { ...x, triggered: false } : x)); }} />
                </AstryxScope>
              )}
              <AstryxScope className="shrink-0">
                <IconButton label={`${t.settings.alertDelete} 1 ${a.from.toUpperCase()} ${a.to.toUpperCase()}`} variant="ghost" size="sm" icon={<CrossSvg className="size-4" />} onClick={() => { vibrate(haptics); setCapHit(false); track('rate_alert_deleted', { from: a.from, to: a.to, via: 'push' }); setAlerts(prev => prev.filter(x => x.id !== a.id)); }} />
              </AstryxScope>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

// Email rate alerts via Resend (English-only strings — same precedent as
// AffiliateLinks). One active alert per email address (v1); firing is
// one-shot, resubscribing re-arms. Needs RESEND_API_KEY on Vercel.
const EmailAlertsTab: React.FC<{ currencies: string[]; baseCur: string }> = ({ currencies, baseCur }) => {
  const [haptics] = useAtom(hapticsAtom);
  const [email, setEmail] = useState('');
  const [from, setFrom] = useState(baseCur);
  const [to, setTo] = useState(currencies.find(c => c !== baseCur) ?? '');
  const [target, setTarget] = useState('');
  const [direction, setDirection] = useState<AlertDirection>('above');
  const [status, setStatus] = useState<'idle' | 'sending' | 'ok' | 'dup' | 'bad' | 'off'>('idle');

  const subscribe = async () => {
    const targetNum = parseFloat(target);
    if (!EMAIL_OK.test(email) || !from || !to || from === to || !(targetNum > 0)) return;
    setStatus('sending');
    try {
      const res = await fetch('/api/alerts/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), base: from, target: to, direction, target_rate: targetNum }),
      });
      if (res.ok) { setStatus('ok'); setTarget(''); track('rate_alert_created', { from, to, direction, kind: 'target', via: 'email' }); }
      else if (res.status === 409) setStatus('dup');
      else if (res.status === 503) setStatus('off');
      else setStatus('bad');
    } catch {
      setStatus('bad');
    }
    vibrate(haptics);
  };

  const ok = EMAIL_OK.test(email) && from && to && from !== to && parseFloat(target) > 0;

  return (
    <div>
      <p className="text-xs opacity-60 mb-2">
        One email when your target hits — no app open needed. One active alert per address.
      </p>
      <AstryxScope className="mb-2">
        <TextInput
          label="Email"
          type="email"
          inputMode="email"
          placeholder="you@example.com"
          value={email}
          onChange={(v) => { setEmail(v); setStatus('idle'); }}
          width="100%"
        />
      </AstryxScope>
      <AlertTargetForm
        currencies={currencies}
        from={from} to={to} target={target} direction={direction}
        setFrom={setFrom} setTo={setTo}
        setTarget={(s) => { setTarget(s); setStatus('idle'); }}
        setDirection={setDirection}
        submitLabel={status === 'sending' ? 'Subscribing…' : 'Notify me'}
        submitDisabled={!ok || status === 'sending'}
        onSubmit={subscribe}
      />
      {status === 'ok' && <p className="text-xs text-success mb-1">Subscribed — check your inbox for confirmation.</p>}
      {status === 'dup' && <p className="text-xs text-warning mb-1">This email already has an active alert.</p>}
      {status === 'bad' && <p className="text-xs text-error mb-1">Something went wrong — try again.</p>}
      {status === 'off' && <p className="text-xs text-warning mb-1">Email alerts aren&apos;t configured yet.</p>}
    </div>
  );
};

// Alerts section: Push (device notifications) and Email tabs sharing one
// target form (AlertTargetForm). Tabbed 2026-10-09 — the two alert types were
// stacked sections with duplicated From/To/Target forms.
const AlertsSection: React.FC<{ currencies: string[]; baseCur: string }> = ({ currencies, baseCur }) => {
  const [tab, setTab] = useState<'push' | 'email'>('push');
  const [haptics] = useAtom(hapticsAtom);
  const t = useTranslation();
  return (
    <div>
      <div className="label">
        <span className="label-text flex items-center gap-2"><BellSvg className="size-5" />{t.settings.rateAlerts}</span>
      </div>
      <AstryxScope className="mb-2">
        <TabList
          role="tablist"
          aria-label={t.settings.rateAlerts}
          value={tab}
          onChange={(v) => { vibrate(haptics); setTab(v as 'push' | 'email'); }}
        >
          <Tab value="push" label={t.settings.alertTabPush} isLabelHidden icon={<BellSvg className="size-4" />} />
          <Tab value="email" label={t.settings.alertTabEmail} isLabelHidden icon={<MailSvg className="size-4" />} />
        </TabList>
      </AstryxScope>
      {tab === 'push'
        ? <PushAlertsTab currencies={currencies} baseCur={baseCur} />
        : <EmailAlertsTab currencies={currencies} baseCur={baseCur} />}
    </div>
  );
};

export default AlertsSection;
