import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Currency2country, DefaultCurrency2Display } from './constants';

const flag = (country: string) => join(__dirname, '../../public/country-flags', `${country}.svg`);

describe('currency flags', () => {
  it('every mapped currency has its flag file', () => {
    const broken = Object.entries(Currency2country).filter(([, country]) => !existsSync(flag(country)));
    expect(broken).toEqual([]);
  });

  it('the default list holds unique lowercase codes', () => {
    expect(new Set(DefaultCurrency2Display).size).toBe(DefaultCurrency2Display.length);
    expect(DefaultCurrency2Display.every((c) => /^[a-z]{3}$/.test(c))).toBe(true);
  });
});
