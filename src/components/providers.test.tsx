// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import IntlProvider from './IntlProvider';
import { ImageWithFallback } from './CountryImg';
import ThemeApplier from './ThemeApplier';
import { useTranslation } from '@/hooks/useTranslation';
import { languageAtom, themeModeAtom } from '@/lib/atoms';
import { translations } from '@/lib/translations';
import type { Language } from '@/lib/types';

vi.mock('next/image', () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ src, alt, onError }: { src: string; alt: string; onError: () => void }) => <img src={src} alt={alt} onError={onError} />,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Key paths of `en` that resolve to nothing in `dict`. */
function missing(en: unknown, dict: unknown, path = ''): string[] {
  if (typeof en === 'string') return typeof dict === 'string' && dict ? [] : [path];
  return Object.entries(en as object).flatMap(([k, v]) =>
    missing(v, (dict as Record<string, unknown> | undefined)?.[k], path ? `${path}.${k}` : k));
}

function messagesFor(language: string) {
  let seen: unknown;
  const Probe = () => { seen = useTranslation(); return null; };
  const store = createStore();
  store.set(languageAtom, language as Language);
  render(<Provider store={store}><IntlProvider><Probe /></IntlProvider></Provider>);
  return seen;
}

describe('IntlProvider', () => {
  it.each(Object.keys(translations))('%s: every string the UI can ask for resolves', (language) => {
    expect(missing(translations.en, messagesFor(language))).toEqual([]);
    expect(document.documentElement.lang).toBe(language);
  });

  it('falls back to English for a stored language that no longer exists', () => {
    expect(missing(translations.en, messagesFor('tlh'))).toEqual([]);
  });
});

describe('ThemeApplier', () => {
  function mountWithOs(dark: boolean) {
    const mq = Object.assign(new EventTarget(), { matches: dark });
    vi.stubGlobal('matchMedia', () => mq);
    const store = createStore();
    render(<Provider store={store}><ThemeApplier /></Provider>);
    return {
      choose: (mode: 'dark' | 'light' | 'system') => act(() => store.set(themeModeAtom, mode)),
      flipOs: (toDark: boolean) => act(() => { mq.matches = toDark; mq.dispatchEvent(new Event('change')); }),
    };
  }
  const theme = () => document.documentElement.getAttribute('data-theme');

  it('opens dark on a light OS, and an explicit choice ignores the OS', () => {
    const { choose, flipOs } = mountWithOs(false);
    expect(theme()).toBe('dark');
    choose('light');
    flipOs(true);
    expect(theme()).toBe('light');
  });

  it('system follows the OS live, and stops following once a theme is chosen', () => {
    const { choose, flipOs } = mountWithOs(false);
    choose('system');
    expect(theme()).toBe('light');
    flipOs(true);
    expect(theme()).toBe('dark');
    choose('light');
    flipOs(false);
    flipOs(true);
    expect(theme()).toBe('light');
  });
});

describe('ImageWithFallback', () => {
  it('walks the fallbacks in order and stops at the last one', () => {
    render(<ImageWithFallback src="/a.svg" alt="x" fallbackSrc={['/a.png', '/img/q.svg']} />);
    const src = () => screen.getByAltText('x').getAttribute('src');
    const seen = [src()];
    for (let i = 0; i < 4; i++) {
      fireEvent.error(screen.getByAltText('x'));
      seen.push(src());
    }
    expect(seen).toEqual(['/a.svg', '/a.png', '/img/q.svg', '/img/q.svg', '/img/q.svg']);
  });
});
