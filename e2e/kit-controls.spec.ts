import { expect, test, type Page } from '@playwright/test';
import { openHome } from './openHome';

// The dialogs, tabs and menus come from the Astryx kit: keyboard behaviour (WAI-ARIA APG) and the app's own look,
// on the narrowest phone, in both themes and with a changed accent.
test.use({ serviceWorkers: 'block', viewport: { width: 320, height: 640 }, actionTimeout: 5000 });

const LIST = { name: 'currency list', id: 'currency_list_modal', trigger: '[data-tour="tour-list-settings"]' };
const ALERTS = { name: 'rate alerts', id: 'rate_alerts_modal', trigger: 'section button.astryx-button' };
const ACCENT = 'rgb(200, 80, 160)';

const openIn = async (page: Page, theme = 'dark') => {
  await page.addInitScript((t) => localStorage.setItem('themeMode', JSON.stringify(t)), theme);
  await openHome(page);
  // Rows come from the client-side fetch, so the page is hydrated once one shows.
  await expect(page.locator('#currencyList > *').first()).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
};
const openDialog = async (page: Page, { id, trigger }: typeof LIST) => {
  const opener = page.locator(trigger).first();
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.locator(`#${id}`);
  await expect(dialog).toBeVisible();
  return { opener, dialog };
};
const changeAccent = (page: Page) =>
  page.addStyleTag({ content: `.astryx-scope { --color-accent: ${ACCENT} !important; --color-text-accent: ${ACCENT} !important; }` });

for (const d of [LIST, ALERTS]) {
  test(`${d.name}: Tab and Shift+Tab never leave the open dialog`, async ({ page }) => {
    await openIn(page);
    await openDialog(page, d);
    for (const key of ['Tab', 'Shift+Tab']) {
      for (let i = 0; i < 30; i++) {
        await page.keyboard.press(key);
        expect(await page.evaluate((id) => !!document.activeElement?.closest(`#${id}`), d.id), `${key} ${i + 1}`).toBe(true);
      }
    }
  });

  test(`${d.name}: its Close button closes it and focus returns to the opener`, async ({ page }) => {
    await openIn(page);
    const { opener, dialog } = await openDialog(page, d);
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  });

  for (const theme of ['dark', 'light']) {
    test(`${d.name}, ${theme}: fits 320px and keeps the app's panel colour, ink and typeface`, async ({ page }) => {
      await openIn(page, theme);
      const { dialog } = await openDialog(page, d);
      const box = (await dialog.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
      expect(box.height).toBeLessThanOrEqual(640);
      const { got, want, spill } = await dialog.evaluate((el) => {
        const probe = document.body.appendChild(document.createElement('i'));
        probe.style.cssText = 'font-style:normal;background:oklch(var(--b1));color:oklch(var(--bc))';
        const look = (e: Element) => { const s = getComputedStyle(e); return [s.backgroundColor, s.color, s.fontFamily, s.fontSize, s.lineHeight]; };
        const panel = el.querySelector('.overflow-y-auto')!;
        return { got: look(el), want: look(probe), spill: panel.scrollWidth - panel.clientWidth };
      });
      expect(got).toEqual(want);
      expect(spill).toBeLessThanOrEqual(0);
    });
  }
}

test('list and settings tabs: arrow keys move, Enter picks, and Close is not a tab', async ({ page }) => {
  await openIn(page);
  const { dialog } = await openDialog(page, LIST);
  const tabs = dialog.getByRole('tablist').first().getByRole('tab');
  await expect(tabs).toHaveCount(2);
  const [list, settings] = [tabs.nth(0), tabs.nth(1)];
  await page.keyboard.press('Shift+Tab');
  await expect(list).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(settings).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(settings).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByRole('tabpanel', { name: 'Settings' })).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect(list).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByRole('tabpanel', { name: 'Currency list' })).toBeVisible();
});

test('rate alert segments move with the arrow keys', async ({ page }) => {
  await openIn(page);
  const { dialog } = await openDialog(page, ALERTS);
  const kinds = dialog.getByRole('radiogroup').first().getByRole('radio');
  await kinds.nth(0).focus();
  await page.keyboard.press('ArrowRight');
  await expect(kinds.nth(1)).toBeFocused();
  await expect(kinds.nth(1)).toBeChecked();
});

for (const [name, index, role] of [['share', 0, 'menuitem'], ['language', 1, 'menuitemradio']] as const) {
  test(`${name} menu: opens on its first row, arrows move, Escape returns focus to the button`, async ({ page }) => {
    await openIn(page);
    const button = page.locator('button[aria-haspopup="menu"]').nth(index);
    await button.focus();
    await page.keyboard.press('Enter');
    const rows = page.getByRole('menu').getByRole(role);
    await expect(rows.nth(0)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(rows.nth(1)).toBeFocused();
    await page.keyboard.press('End');
    await expect(rows.last()).toBeFocused();
    await expect(rows.last()).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(button).toBeFocused();
  });
}

test('the language menu picks by keyboard and marks the chosen row', async ({ page }) => {
  await openIn(page);
  const button = page.locator('button[aria-haspopup="menu"]').nth(1);
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitemradio').first()).toBeFocused();
  await page.keyboard.type('fran');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('language'))).toBe('"fr"');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitemradio', { checked: true })).toHaveText('Français');
});

for (const theme of ['dark', 'light']) {
  test(`${theme}: a changed accent reaches the chosen language and the chosen tab`, async ({ page }) => {
    await openIn(page, theme);
    await changeAccent(page);
    const button = page.locator('button[aria-haspopup="menu"]').nth(1);
    await button.click();
    const chosen = page.getByRole('menuitemradio', { checked: true });
    await expect(chosen).toBeVisible();
    await expect.poll(() => chosen.getByText('English').evaluate((e) => getComputedStyle(e).color)).toBe(ACCENT);
    await page.keyboard.press('Escape');

    const { dialog } = await openDialog(page, LIST);
    const tab = dialog.getByRole('tab', { selected: true });
    await expect.poll(() => tab.evaluate((t, accent) => [t, ...t.querySelectorAll('*')].some((e) =>
      [getComputedStyle(e), getComputedStyle(e, '::after'), getComputedStyle(e, '::before')].some((s) => s.backgroundColor === accent || s.color === accent)), ACCENT)).toBe(true);
  });
}
