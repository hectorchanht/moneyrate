'use client';

import { languageAtom } from '@/lib/atoms';
import { translations } from '@/lib/translations';
import { useAtomValue } from 'jotai';
import { NextIntlClientProvider, type AbstractIntlMessages } from 'next-intl';
import { ReactNode, useEffect } from 'react';

// next-intl is the fleet-standard i18n runtime for the Next lane (Dawn
// External Standard Shelf, Playbook §1.6) — it replaces the hand-rolled
// LanguageContext. Locale state stays in the jotai languageAtom
// (localStorage-persisted; switched from the page/modal language menus);
// this provider feeds next-intl the active locale and its messages.
//
// The per-namespace English fallback (tour/settings/tools/home) replicates
// the contract the old useTranslation hook enforced per key — merged here,
// once, so every consumer sees fully-resolved messages. Top-level keys come
// from the active locale only, exactly as before.
export default function IntlProvider({ children }: { children: ReactNode }) {
  const language = useAtomValue(languageAtom);
  // Locale literals differ per locale (some namespaces are absent in some
  // locales' types) — resolve through a loose record view, as the old hook
  // did, and let the merges below supply the missing namespaces from en.
  const dict = (translations[language as keyof typeof translations] || translations.en) as unknown as Record<string, unknown>;
  const en = translations.en as unknown as Record<string, Record<string, string> | undefined>;
  const messages = {
    ...dict,
    tour: { ...en.tour, ...(dict.tour as Record<string, string> | undefined) },
    settings: { ...en.settings, ...(dict.settings as Record<string, string> | undefined) },
    tools: { ...en.tools, ...(dict.tools as Record<string, string> | undefined) },
    home: { ...en.home, ...(dict.home as Record<string, string> | undefined) },
  } as AbstractIntlMessages;

  // Keep <html lang> in sync with the chosen language (screen readers use
  // it for pronunciation; it was hardcoded to "en" despite 30 locales).
  useEffect(() => {
    if (typeof document !== 'undefined') document.documentElement.lang = language;
  }, [language]);

  return (
    <NextIntlClientProvider locale={language} messages={messages} timeZone="UTC">
      {children}
    </NextIntlClientProvider>
  );
}
