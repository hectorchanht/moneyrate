import { useMessages } from 'next-intl';
import { translations } from '@/lib/translations';

// All 30 locales now author a `tour` namespace (03-02), but each locale's
// `as const` literal string types differ from `en`'s, so a return type pinned
// to `typeof translations.en.tour` (all-literal) would reject every other
// locale's dict at the structural-assignability check. Widen only `tour`'s
// value types to `string` here (call sites only need string access, never
// the literal) while leaving `home`/`settings` typed exactly as `en`'s shape
// (their values are locale-invariant in structure, only literals differ,
// which is fine since nothing narrows on those literals).
type TourNamespace = { [K in keyof typeof translations.en.tour]: string };
type SettingsNamespace = { [K in keyof typeof translations.en.settings]: string };
type ToolsNamespace = { [K in keyof typeof translations.en.tools]: string };
type HomeNamespace = { [K in keyof typeof translations.en.home]: string };
type TranslationDictionary = Omit<typeof translations.en, 'tour' | 'settings' | 'tools' | 'home'> & {
  tour?: Partial<TourNamespace>;
  settings?: Partial<SettingsNamespace>;
  tools?: Partial<ToolsNamespace>;
  home?: Partial<HomeNamespace>;
};

export function useTranslation(): TranslationDictionary & { tour: TourNamespace; settings: SettingsNamespace; tools: ToolsNamespace; home: HomeNamespace } {
  // Messages are resolved by next-intl (IntlProvider): the active locale's
  // dictionary with per-key en fallback already merged for `tour` (D-04 —
  // so `i18n.tour.replayLabel` always resolves even for locales that haven't
  // authored the tour namespace yet), `settings` (new keys only need
  // authoring in en + translated locales), `tools` (the /trip, /compare,
  // /batch pages: en + zh-TW + zh-CN authored) and `home` (whyFree line:
  // en + zh-TW only, no Simplified form). This hook is the typed view over
  // that store; the dictionary-access API is unchanged for consumers.
  return useMessages() as unknown as TranslationDictionary & { tour: TourNamespace; settings: SettingsNamespace; tools: ToolsNamespace; home: HomeNamespace };
}
