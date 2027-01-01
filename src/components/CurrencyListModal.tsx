import { useTranslation } from '@/hooks/useTranslation';
import { GUMROAD_PRO_URL } from '@/lib/affiliates';
import {
  compactRowsAtom,
  copyFormatAtom,
  currency2DisplayAtom,
  defaultCurrencyValueAtom,
  defaultCurrencyValueDpAtom,
  hapticsAtom,
  isDefaultCurrencyValueAtom,
  isEditingAtom,
  languageAtom,
  licenseKeyAtom,
  PERSISTED_ATOM_KEYS,
  proAtom,
  showChangePctAtom,
  showCopyButtonsAtom,
  showPinButtonsAtom,
  sortModeAtom,
  themeModeAtom
} from '@/lib/atoms';
import { DefaultCurrency2Display } from '@/lib/constants';
import { vibrate } from '@/lib/fns';
import { AddSvg, CheckSvg, CopySvg, CrossSvg, ListSvg, SettingSvg, TableSvg, XSvg } from '@/lib/svgs';
import { track } from '@/lib/analytics';
import { CopyFormat, Language, SortMode, ThemeMode } from '@/lib/types';
import { useAtom } from 'jotai';
import React, { useEffect, useMemo, useState } from 'react';
import { Button, IconButton, Selector, Switch, Tab, TabList, TextInput, ToggleButton } from '@astryxdesign/core';
import AppDialog from './AppDialog';
import AstryxScope from './AstryxScope';
import CountryImg from './CountryImg';
import AlertsSection from './RateAlerts';

export type LanguageOption = {
  value: Language;
  label: string;
};

// Shared with the top-bar globe menu (page.tsx) so the dropdown and the
// settings select always list the same 30 languages.
export const languageOptions: LanguageOption[] = [
  { value: 'en', label: 'English' },
  { value: 'zh-TW', label: '繁體中文' },
  { value: 'zh-CN', label: '简体中文' },
  { value: 'ja', label: '日本語' },
  { value: 'ko', label: '한국어' },
  { value: 'fr', label: 'Français' },
  { value: 'de', label: 'Deutsch' },
  { value: 'es', label: 'Español' },
  { value: 'it', label: 'Italiano' },
  { value: 'pt', label: 'Português' },
  { value: 'ru', label: 'Русский' },
  { value: 'ar', label: 'العربية' },
  { value: 'hi', label: 'हिन्दी' },
  { value: 'bn', label: 'বাংলা' },
  { value: 'pa', label: 'ਪੰਜਾਬੀ' },
  { value: 'ur', label: 'اردو' },
  { value: 'vi', label: 'Tiếng Việt' },
  { value: 'th', label: 'ไทย' },
  { value: 'id', label: 'Bahasa Indonesia' },
  { value: 'ms', label: 'Bahasa Melayu' },
  { value: 'nl', label: 'Nederlands' },
  { value: 'sv', label: 'Svenska' },
  { value: 'no', label: 'Norsk' },
  { value: 'da', label: 'Dansk' },
  { value: 'fi', label: 'Suomi' },
  { value: 'pl', label: 'Polski' },
  { value: 'ro', label: 'Română' },
  { value: 'sk', label: 'Slovenčina' },
  { value: 'sl', label: 'Slovenščina' },
  { value: 'tr', label: 'Türkçe' },
]


interface CurrencyListModalProps {
  data: Record<string, string>;
  baseCur: string;
}

interface CurrencyListTableProps {
  data: Record<string, string>;
}




interface CurrencyListTableProps {
  data: Record<string, string>;
}

// Pro license settings (English-only strings — same precedent as AffiliateLinks).
// The key is a Gumroad license key for the paid tier; verified via /api/license.


export const ProSettings: React.FC = () => {
  const [licenseKey, setLicenseKey] = useAtom(licenseKeyAtom);
  const [pro, setPro] = useAtom(proAtom);
  const [haptics] = useAtom(hapticsAtom);
  const [input, setInput] = useState(licenseKey);
  const [status, setStatus] = useState<'idle' | 'checking' | 'ok' | 'bad'>('idle');

  const verify = async () => {
    const key = input.trim();
    // Guard mirrors the old native `disabled` (Astryx isDisabled is ARIA-only).
    if (!key || status === 'checking') return;
    setStatus('checking');
    try {
      const res = await fetch(`/api/license?key=${encodeURIComponent(key)}`);
      const json = await res.json();
      if (json?.valid) {
        setLicenseKey(key);
        setPro(true);
        setStatus('ok');
      } else {
        setPro(false);
        setStatus('bad');
      }
    } catch {
      setStatus('bad');
    }
    vibrate(haptics);
  };

  const remove = () => {
    setLicenseKey('');
    setPro(false);
    setInput('');
    setStatus('idle');
    vibrate(haptics);
  };

  return (
    <div>
      <div className="label">
        <span className="label-text flex items-center gap-2">
          ✦ MoneyRate Pro
          {pro && <span className="badge badge-success badge-sm">Active</span>}
        </span>
      </div>
      <p className="text-xs opacity-60 mb-2">
        Unlimited rate alerts + white-label embeds. <a href="/api-docs#pro" className="link">Learn more</a>
      </p>
      {!pro && (
        <AstryxScope className="mb-2">
          <Button label="✦ Get Pro — $5/month" variant="primary" size="sm" width="100%" href={GUMROAD_PRO_URL} target="_blank" rel="noopener" onClick={() => track('pro_checkout_started', { location: 'settings_pro' })} />
        </AstryxScope>
      )}
      <AstryxScope className="flex gap-2 mb-1">
        <TextInput
          label="Pro license key"
          isLabelHidden
          size="sm"
          placeholder="Gumroad license key"
          value={input}
          onChange={(v) => { setInput(v); setStatus('idle'); }}
          containerClassName="flex-1 min-w-0"
          controlClassName="font-mono"
        />
        {/* T28: isLoading → Astryx swaps the icon for a spinner in place, sets aria-busy and blocks clicks (busy-disabled) until /api/license answers; label kept. */}
        <IconButton variant="primary" size="sm" onClick={verify} isDisabled={!input.trim()} isLoading={status === 'checking'} label={pro ? 'Re-verify' : 'Activate'} tooltip={pro ? 'Re-verify' : 'Activate'} icon={<CheckSvg className="size-5" />} />
        {(pro || licenseKey) && (
          <IconButton variant="ghost" size="sm" onClick={remove} label="Remove" tooltip="Remove" icon={<XSvg className="size-5" />} />
        )}
      </AstryxScope>
      {status === 'bad' && (
        <p className="text-xs text-error mb-1">That key didn&apos;t verify — check it and try again.</p>
      )}
      {status === 'ok' && (
        <p className="text-xs text-success mb-1">Pro activated — unlimited alerts unlocked.</p>
      )}
    </div>
  );
};


// Supporter section for tippers. A Gumroad tip-jar license key (verified via
// /api/verify-tip) marks the user as a supporter — localStorage
// "dawn_supporter" — which future features can gate on via isSupporter()
// (see lib/affiliates.ts). Verification does NOT hide the Sponsored strip;
// supporters get an explicit opt-in toggle instead: only the toggle sets
// "dawn_sponsored_hidden", which AffiliateLinks honors (it also listens for
// the "dawn-sponsored-visibility" window event so the strip hides/shows
// immediately, no reload needed). The key itself is kept in
// "dawn_tip_license_key" so the input stays pre-filled (and copyable) for
// re-verifying on this or another device/app. The stored key is only ever
// sent to /api/verify-tip on an explicit Verify click — never auto-submitted.
// The admin license key also verifies here.
export const SponsoredStripSettings: React.FC = () => {
  const t = useTranslation();
  const [haptics] = useAtom(hapticsAtom);
  const [supporter, setSupporter] = useState(false);
  const [hideStrip, setHideStrip] = useState(false);
  const [input, setInput] = useState('');
  const [status, setStatus] = useState<'idle' | 'checking' | 'bad'>('idle');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      // Migration: anyone who verified under the old auto-hide flow has a
      // stored key (or the hidden flag) — they count as supporters, and
      // their strip visibility is left exactly as it was.
      if (
        localStorage.getItem('dawn_supporter') === '1' ||
        localStorage.getItem('dawn_tip_license_key') ||
        localStorage.getItem('dawn_sponsored_hidden') === '1'
      ) {
        localStorage.setItem('dawn_supporter', '1');
        setSupporter(true);
      }
      if (localStorage.getItem('dawn_sponsored_hidden') === '1') setHideStrip(true);
      const stored = localStorage.getItem('dawn_tip_license_key');
      if (stored) setInput(stored);
    }
  }, []);

  const verify = async () => {
    const key = input.trim();
    // Guard mirrors the old native `disabled` (Astryx isDisabled is ARIA-only).
    if (!key || status === 'checking') return;
    setStatus('checking');
    try {
      const res = await fetch('/api/verify-tip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ licenseKey: key }),
      });
      const json = await res.json();
      if (json?.ok) {
        // Choice, not auto-hide: mark supporter, keep the key, leave the
        // strip showing until the user flips the toggle below.
        localStorage.setItem('dawn_supporter', '1');
        localStorage.setItem('dawn_tip_license_key', key);
        setSupporter(true);
        setStatus('idle');
        track('tip_verified', { success: true });
        track('supporter_status_changed', { is_supporter: true });
      } else {
        setStatus('bad');
        track('tip_verified', { success: false });
      }
    } catch {
      setStatus('bad');
    }
    vibrate(haptics);
  };

  const toggleHideStrip = () => {
    // Only the visibility flag is touched — the key and supporter status
    // stay, so this is reversible from the same toggle.
    const next = !hideStrip;
    if (next) {
      localStorage.setItem('dawn_sponsored_hidden', '1');
    } else {
      localStorage.removeItem('dawn_sponsored_hidden');
    }
    setHideStrip(next);
    window.dispatchEvent(new Event('dawn-sponsored-visibility'));
    vibrate(haptics);
  };

  const copyKey = async () => {
    const key = input.trim();
    if (!key) return;
    try {
      await navigator.clipboard.writeText(key);
    } catch {
      // Fallback for non-secure contexts: temporary textarea + execCommand.
      const ta = document.createElement('textarea');
      ta.value = key;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch {
        /* noop */
      }
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
    vibrate(haptics);
  };

  return (
    <div>
      <div className="label">
        <span className="label-text flex items-center gap-2">
          {supporter ? t.settings.supporterThanks : t.settings.supporterHeading}
          {supporter && hideStrip && <span className="badge badge-success badge-sm">Hidden</span>}
        </span>
      </div>
      {supporter ? (
        <>
          <div className="flex items-center gap-3 mb-1 select-none">
            <AstryxScope className="shrink-0">
              <Switch label={t.settings.supporterHideStrip} isLabelHidden value={hideStrip} onChange={() => toggleHideStrip()} />
            </AstryxScope>
            <span className="text-sm">{t.settings.supporterHideStrip}</span>
          </div>
          <p className="text-xs opacity-60 mb-2">{t.settings.supporterHideStripNote}</p>
        </>
      ) : (
        <p className="text-xs opacity-60 mb-2">
          Tipped us on Gumroad? Enter the license key from your purchase receipt email to hide the tip jar strip.
        </p>
      )}
      <AstryxScope className="flex gap-2 mb-1">
        <TextInput
          label="Tip license key"
          isLabelHidden
          size="sm"
          placeholder="Tip license key"
          value={input}
          onChange={(v) => { setInput(v); setStatus('idle'); }}
          containerClassName="flex-1 min-w-0"
          controlClassName="font-mono"
        />
        {!supporter && (
          <IconButton
            variant="primary"
            size="sm"
            onClick={verify}
            isDisabled={!input.trim()}
            isLoading={status === 'checking'}
            label="Verify"
            tooltip="Verify"
            icon={<CheckSvg className="size-5" />}
          />
        )}
        <IconButton
          variant="ghost"
          size="sm"
          onClick={copyKey}
          isDisabled={!input.trim()}
          tooltip="Copy the key for use on another device or app"
          label="Copy tip license key"
          icon={copied ? <CheckSvg className="size-5" /> : <CopySvg className="size-5" />}
        />
      </AstryxScope>
      {status === 'bad' && !supporter && (
        <p className="text-xs text-error mb-1">That key didn&apos;t verify — check the license key in your Gumroad receipt email.</p>
      )}
    </div>
  );
};


// ---- Settings UI primitives (sectioned layout, 2026-10-23 rebuild) ----

const Section: React.FC<{ title?: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="mb-4">
    {title && <h3 className="px-1 mb-1.5 text-xs font-semibold uppercase tracking-widest opacity-50">{title}</h3>}
    <div className="rounded-xl bg-base-200/60 divide-y divide-base-300/50 px-3">
      {children}
    </div>
  </section>
);

const ToggleRow: React.FC<{ label: string; hint?: string; checked: boolean; onChange: () => void }> = ({ label, hint, checked, onChange }) => (
  <div className="flex items-center justify-between gap-3 py-2.5">
    <span className="min-w-0">
      <span className="block text-sm">{label}</span>
      {hint && <span className="mt-0.5 block text-xs opacity-60">{hint}</span>}
    </span>
    <AstryxScope className="shrink-0">
      <Switch label={label} isLabelHidden value={checked} onChange={() => onChange()} />
    </AstryxScope>
  </div>
);

const SelectRow: React.FC<{ id: string; label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }> = ({ id, label, value, onChange, options }) => (
  <div className="py-2.5">
    <AstryxScope>
      <Selector id={id} label={label} value={value} onChange={onChange} options={options} />
    </AstryxScope>
  </div>
);

const NumberRow: React.FC<{ label: string; hint?: string; value: number; min?: number; onChange: (v: number) => void }> = ({ label, hint, value, onChange }) => (
  <div className="flex items-center justify-between gap-3 py-2.5">
    <span className="min-w-0">
      <span className="block text-sm">{label}</span>
      {hint && <span className="mt-0.5 block text-xs opacity-60">{hint}</span>}
    </span>
    <AstryxScope className="w-28 shrink-0">
      <TextInput label={label} isLabelHidden size="sm" inputMode="numeric"
        value={String(value)}
        onChange={(v) => { const n = parseInt(v); onChange(isNaN(n) ? 0 : n); }}
        controlClassName="text-right tabular-nums" />
    </AstryxScope>
  </div>
);


const CurrencySetting: React.FC<{ baseCur: string }> = ({ baseCur }) => {
  const [isDefaultCurrencyValue, setIsDefaultCurrencyValue] = useAtom(isDefaultCurrencyValueAtom);
  const [defaultCurrencyValue, setDefaultCurrencyValue] = useAtom(defaultCurrencyValueAtom);
  const [defaultCurrencyValueDp, setDefaultCurrencyValueDp] = useAtom(defaultCurrencyValueDpAtom);
  const [isEditing, setIsEditing] = useAtom(isEditingAtom);
  const [currency2Display, setCurrency2Display] = useAtom(currency2DisplayAtom);
  const [language, setLanguage] = useAtom(languageAtom);
  const [sortMode, setSortMode] = useAtom(sortModeAtom);
  const [themeMode, setThemeMode] = useAtom(themeModeAtom);
  const [showChangePct, setShowChangePct] = useAtom(showChangePctAtom);
  const [compactRows, setCompactRows] = useAtom(compactRowsAtom);
  const [copyFormat, setCopyFormat] = useAtom(copyFormatAtom);
  const [haptics, setHaptics] = useAtom(hapticsAtom);
  const [showPinButtons, setShowPinButtons] = useAtom(showPinButtonsAtom);
  const [showCopyButtons, setShowCopyButtons] = useAtom(showCopyButtonsAtom);
  const [, setLicenseKey] = useAtom(licenseKeyAtom);
  const [, setPro] = useAtom(proAtom);
  const t = useTranslation();

  const sortOptions: { value: SortMode; label: string }[] = [
    { value: 'custom', label: t.settings.sortCustom },
    { value: 'name', label: t.settings.sortName },
    { value: 'value', label: t.settings.sortValue },
    { value: 'change', label: t.settings.sortChange },
  ];

  const themeOptions: { value: ThemeMode; label: string }[] = [
    { value: 'dark', label: t.settings.themeDark },
    { value: 'light', label: t.settings.themeLight },
    { value: 'system', label: t.settings.themeSystem },
  ];

  const copyFormatOptions: { value: CopyFormat; label: string }[] = [
    { value: 'full', label: t.settings.copyFormatFull },
    { value: 'value', label: t.settings.copyFormatValue },
  ];

  const resetAllSettings = () => {
    if (!window.confirm(t.settings.resetAllSettingsConfirm)) return;
    // Remove only this app's persisted keys instead of nuking all same-origin localStorage.
    PERSISTED_ATOM_KEYS.forEach((key) => localStorage.removeItem(key));
    setCurrency2Display(DefaultCurrency2Display);
    setLanguage('en');
    setSortMode('custom');
    setThemeMode('system');
    setShowChangePct(false);
    setCompactRows(false);
    setCopyFormat('full');
    setShowCopyButtons(true);
    setHaptics(true);
    setLicenseKey('');
    setPro(false);
    window.location.reload();
  };

  return (
    <div className="pb-2">
      <Section title={t.settings.sectionAmount}>
        <NumberRow label={t.settings.defaultAmount} hint={t.settings.defaultAmountHint}
          value={defaultCurrencyValue} min={0} onChange={setDefaultCurrencyValue} />
        <ToggleRow label={t.settings.resetOnBaseSwitch}
          checked={isDefaultCurrencyValue} onChange={() => setIsDefaultCurrencyValue(!isDefaultCurrencyValue)} />
        <NumberRow label={t.settings.decimalPlaces}
          value={defaultCurrencyValueDp ?? 0} min={0} onChange={setDefaultCurrencyValueDp} />
      </Section>

      <Section title={t.settings.sectionDisplay}>
        <ToggleRow label={t.settings.show24hChange} hint={t.settings.show24hChangeHint}
          checked={showChangePct} onChange={() => { vibrate(haptics); setShowChangePct(!showChangePct); }} />
        <ToggleRow label={t.settings.compactRows}
          checked={compactRows} onChange={() => { vibrate(haptics); setCompactRows(!compactRows); }} />
        <SelectRow id="settings-sort" label={t.settings.sortBy}
          value={sortMode} onChange={(v) => setSortMode(v as SortMode)} options={sortOptions} />
        <SelectRow id="settings-theme" label={t.settings.theme}
          value={themeMode} onChange={(v) => { vibrate(haptics); setThemeMode(v as ThemeMode); }} options={themeOptions} />
        <ToggleRow label={t.settings.haptics}
          checked={haptics} onChange={() => { setHaptics(!haptics); vibrate(!haptics); }} />
      </Section>

      <Section title={t.settings.sectionCurrencies}>
        <ToggleRow label={t.settings.editList} hint={t.settings.editListHint}
          checked={isEditing} onChange={() => setIsEditing(!isEditing)} />
        <div className="py-2.5">
          <AstryxScope>
            <TextInput id="settings-currencies" label={t.settings.currenciesHint} size="sm"
              value={currency2Display.filter(Boolean).join(', ')}
              onChange={(v) => setCurrency2Display(v.split(',').map(c => c.trim()).filter(Boolean))}
              controlClassName="font-mono" />
          </AstryxScope>
        </div>
      </Section>

      <Section title={t.settings.sectionLanguage}>
        <SelectRow id="settings-language" label={t.settings.language}
          value={language}
          onChange={(v) => { const next = languageOptions.find(opt => opt.value === v)?.value; if (next) setLanguage(next as Language); }}
          options={languageOptions} />
      </Section>

      <Section title={t.settings.sectionSharing}>
        <SelectRow id="settings-copy-format" label={t.settings.copyFormat}
          value={copyFormat} onChange={(v) => { vibrate(haptics); setCopyFormat(v as CopyFormat); }} options={copyFormatOptions} />
        <ToggleRow label={t.settings.pinButtons} hint={t.settings.pinButtonsHint}
          checked={showPinButtons} onChange={() => { vibrate(haptics); setShowPinButtons(!showPinButtons); }} />
        <ToggleRow label={t.settings.copyButtons}
          checked={showCopyButtons} onChange={() => { vibrate(haptics); setShowCopyButtons(!showCopyButtons); }} />
      </Section>

      <Section>
        <AlertsSection currencies={currency2Display} baseCur={baseCur} />
      </Section>

      <Section>
        <ProSettings />
      </Section>

      <Section>
        <SponsoredStripSettings />
      </Section>

      <Section title={t.settings.sectionDanger}>
        <div className="py-2.5">
          <AstryxScope>
            <Button label={t.settings.resetAllSettings} variant="destructive" size="sm" width="100%" onClick={resetAllSettings} />
          </AstryxScope>
        </div>
      </Section>
    </div>
  );
};


const CurrencyListTable: React.FC<CurrencyListTableProps> = ({ data }) => {
  const [currency2Display, setCurrency2Display] = useAtom(currency2DisplayAtom);
  const [filter, setFilter] = useState('');
  const t = useTranslation();

  const addCurrency2Display = (name: string) => {
    setCurrency2Display(prev => [...prev, name]);
  };

  const removeCurrency2Display = (name: string) => {
    setCurrency2Display(prev => prev.filter(c => c !== name));
  };

  const filteredEntries = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const entries = Object.entries(data ?? {});
    if (!q) return entries;
    return entries.filter(
      ([code, name]) => code.toLowerCase().includes(q) || name.toLowerCase().includes(q)
    );
  }, [data, filter]);

  return <div className="overflow-x-auto">
    {/* NOTE (v1): English-only placeholder; the site's 30 locales fall back to it. */}
    <AstryxScope className="mb-2">
      <TextInput
        label="Filter currencies"
        isLabelHidden
        size="sm"
        value={filter}
        onChange={(v) => setFilter(v)}
        placeholder="Filter currencies…"
      />
    </AstryxScope>
    <table className="table">
      <thead>
        <tr>
          <td></td>
          <td></td>
          <th>{t.settings.code}</th>
          <th>{t.settings.name}</th>
        </tr>
      </thead>
      <tbody>
        {filteredEntries.map(([code, name]) => {
          const listed = currency2Display.includes(code);
          return <tr className="hover" key={code}>
            <td className='py-0 pl-0'>
              {/* ToggleButton: keyboard-focusable, named for screen readers
                  (label), pressed state exposed via isPressed. */}
              <AstryxScope>
                <ToggleButton
                  label={listed ? `Remove ${code.toUpperCase()} from list` : `Add ${code.toUpperCase()} to list`}
                  isPressed={listed}
                  isIconOnly
                  icon={listed ? <CrossSvg className={'size-6'} /> : <AddSvg className={'size-6'} />}
                  onPressedChange={() => listed ? removeCurrency2Display(code) : addCurrency2Display(code)}
                />
              </AstryxScope>
            </td>
            <td className='p-0'><CountryImg code={code} /></td>
            <td className='px-0 text-center'>{code}</td>
            <td className='px-0 truncate' title={name}>{name}</td>
          </tr>
        })}
      </tbody>
    </table>
  </div>
};

const TAB_NAMES = { list: 'Currency list', settings: 'Settings' };
type ListTab = keyof typeof TAB_NAMES;

const CurrencyListModal: React.FC<CurrencyListModalProps> = ({ data, baseCur }) => {
  // Default to the currency list tab: the toolbar icon is a list icon,
  // so users expect the list — not Settings — on open.
  const [activeTab, setActiveTab] = useState<ListTab>('list');
  const [open, setOpen] = useState(false);
  const closeModal = () => setOpen(false);

  return (
    <div className='h-[44px] w-[44px] flex items-center justify-center'>
      <button type="button" onClick={() => setOpen(true)} aria-label="Open currency list and settings" data-tour="tour-list-settings">
        <ListSvg />
      </button>

      <AppDialog id="currency_list_modal" label="Currency list and settings" open={open} onClose={closeModal} className="p-2">
        {/* Focus opens on Close, as in the rate-alert dialog: on a tab, the kit's arrow-key hint
            would cover the filter field and take the first Escape. */}
        <div className="flex items-center gap-1 mb-2">
          <AstryxScope className="flex-1 min-w-0">
            <TabList role="tablist" className="mr-tabs" aria-label="Currency list and settings" layout="fill" size="lg" value={activeTab} onChange={(v) => { setActiveTab(v as ListTab); if (v === 'settings') track('settings_opened'); }}>
              <Tab value="list" label={TAB_NAMES.list} isLabelHidden panelId="currency_list_panel" icon={<TableSvg />} />
              <Tab value="settings" label={TAB_NAMES.settings} isLabelHidden panelId="currency_list_panel" icon={<SettingSvg />} />
            </TabList>
          </AstryxScope>
          <AstryxScope className="shrink-0">
            <IconButton data-autofocus label="Close" variant="ghost" size="lg" icon={<XSvg />} onClick={closeModal} />
          </AstryxScope>
        </div>

        <div role="tabpanel" id="currency_list_panel" aria-label={TAB_NAMES[activeTab]}>
          {activeTab === 'list' ? <CurrencyListTable data={data} /> : <CurrencySetting baseCur={baseCur} />}
        </div>
      </AppDialog>
    </div>
  );
}

export default CurrencyListModal;
