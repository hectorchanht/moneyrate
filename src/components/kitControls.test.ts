import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

// Dialogs, tabs, menus, switches and radio groups come from the Astryx kit, never from hand-made markup.
// `role="tablist"` on the kit's own <TabList> is how it is asked for the tabs pattern.
it('no component hand-makes a control the kit has', () => {
  const src = path.resolve(__dirname, '..');
  const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx') && !f.includes('.test.'));
  expect(files.length).toBeGreaterThan(20);
  const code = (f: string) =>
    readFileSync(path.join(src, f), 'utf8')
      .replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')
      .replace(/<TabList\s+role="tablist"/g, '<TabList');
  const handMade = /<dialog\b|\.showModal\(|role=["'{]+(dialog|alertdialog|menu|menuitem|menuitemradio|tablist|tab|radiogroup|radio|switch)["']/;
  expect(files.filter((f) => handMade.test(code(f)))).toEqual([]);
});
