// Credit seam (conv-556, Dawn-App-Playbook §G "Credit from commit details"):
// history has Claude Code co-authors, so the whyFree line may never give the
// creator sole credit. Every locale that ships whyFree must name the AI.
import { describe, expect, it } from 'vitest';
import { translations } from './translations';

describe('whyFree credits the AI co-builder', () => {
  const lines = Object.entries(translations)
    .map(([loc, d]) => [loc, (d as { home?: { whyFree?: string } }).home?.whyFree] as const)
    .filter((x): x is readonly [string, string] => typeof x[1] === 'string');

  it('at least the en line is checked', () => {
    expect(lines.map(([l]) => l)).toContain('en');
  });

  it.each(lines)('%s names AI beside the creator', (_loc, line) => {
    expect(line).toMatch(/\bwith AI\b|與 ?AI/);
  });
});
