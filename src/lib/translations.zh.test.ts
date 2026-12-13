// zh script-leak seam (Dawn display-layer rule, Playbook §E): every string the
// zh-CN dictionary ships must be Simplified, and every zh-TW string
// Traditional. A Traditional-only character in zh-CN (the 代碼 / 名稱 leak
// found by the 2026-12-13 fleet sweep on moneyrate.dawnstudio.app) or a
// Simplified-only one in zh-TW fails here, so the leak can never ship again.
//
// Judge: findScriptLeaks from @dawn-studio/zh-convert. A false positive is
// fixed in that lib (SHARED_HANZI / corpus + test), never with a local table.
import { findScriptLeaks, formatScriptLeaks, type ZhScript } from '@dawn-studio/zh-convert';
import { describe, expect, it } from 'vitest';
import { translations } from './translations';

// Every zh dictionary and the script its UI renders in. A new zh locale must
// be added here, or the coverage test below fails.
const ZH_LOCALES: Record<string, ZhScript> = {
  'zh-CN': 'zh-Hans',
  'zh-TW': 'zh-Hant',
};

/** Every leaf string in a dictionary, with its dotted key path. */
function leaves(node: unknown, path = ''): Array<[string, string]> {
  if (typeof node === 'string') return [[path, node]];
  if (node && typeof node === 'object') {
    return Object.entries(node).flatMap(([k, v]) => leaves(v, path ? `${path}.${k}` : k));
  }
  return [];
}

async function leaksIn(dict: unknown, script: ZhScript): Promise<string[]> {
  const out: string[] = [];
  for (const [key, value] of leaves(dict)) {
    const found = await findScriptLeaks(value, script);
    if (found.length) out.push(formatScriptLeaks(found, key));
  }
  return out;
}

describe('zh dictionaries carry no script leaks', () => {
  it('covers every zh locale in translations.ts', () => {
    const zh = Object.keys(translations).filter((l) => l.startsWith('zh'));
    expect(zh.sort()).toEqual(Object.keys(ZH_LOCALES).sort());
  });

  for (const [locale, script] of Object.entries(ZH_LOCALES)) {
    it(`${locale} (${script}): findScriptLeaks over every value = []`, async () => {
      const dict = translations[locale as keyof typeof translations];
      expect(leaves(dict).length).toBeGreaterThan(50);
      expect(await leaksIn(dict, script)).toEqual([]);
    });
  }

  // The gate must be able to fail: a seeded leak in each direction is caught.
  it('catches a seeded leak (Traditional in zh-Hans, Simplified in zh-Hant)', async () => {
    expect(await leaksIn({ tools: { code: '代碼' } }, 'zh-Hans')).not.toEqual([]);
    expect(await leaksIn({ tools: { code: '代码' } }, 'zh-Hant')).not.toEqual([]);
  });
});
