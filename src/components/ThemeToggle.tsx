'use client';

import AstryxScope from '@/components/AstryxScope';
import { hapticsAtom, themeModeAtom } from '@/lib/atoms';
import { vibrate } from '@/lib/fns';
import { MonitorSvg, MoonSvg, SunSvg } from '@/lib/svgs';
import type { ThemeMode } from '@/lib/types';
import { IconButton } from '@astryxdesign/core';
import { useAtom, useAtomValue } from 'jotai';
import { useEffect, useState } from 'react';

const NEXT_MODE: Record<ThemeMode, ThemeMode> = { dark: 'light', light: 'system', system: 'dark' };

// One-tap theme cycler: dark -> light -> system -> dark.
// The icon always shows the CURRENT state (moon = dark, sun = light,
// monitor = system) — never the action — so all three states read distinctly.
export default function ThemeToggle() {
  const [themeMode, setThemeMode] = useAtom(themeModeAtom);
  const haptics = useAtomValue(hapticsAtom);
  // Avoid a hydration mismatch: render the default until mounted,
  // then reflect the persisted preference.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const mode: ThemeMode = mounted ? themeMode : 'dark';
  const label = `Theme: ${mode} (tap to change)`;

  return (
    <AstryxScope className="shrink-0 flex items-center justify-center">
      <IconButton
        label={label}
        tooltip={label}
        data-tour="tour-theme-toggle"
        variant="ghost"
        size="lg"
        icon={mode === 'dark' ? <MoonSvg /> : mode === 'light' ? <SunSvg /> : <MonitorSvg />}
        onClick={() => { vibrate(haptics); setThemeMode(NEXT_MODE[themeMode]); }}
      />
    </AstryxScope>
  );
}
