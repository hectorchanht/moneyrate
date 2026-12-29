import { expect, test, type Page } from '@playwright/test';
import { openHome } from './openHome';

// The home page's two <dialog>s: out of the Tab order while closed, keyboard-usable while open.
test.use({ serviceWorkers: 'block' });

const DIALOGS = [
  { name: 'currency list', id: 'currency_list_modal', trigger: '[data-tour="tour-list-settings"]' },
  { name: 'rate alerts', id: 'rate_alerts_modal', trigger: 'section button.astryx-button' },
];

const focusIsInside = (page: Page, id: string) =>
  page.evaluate((dialogId) => !!document.activeElement?.closest(`#${dialogId}`), id);

test('the home page hydrates without a server/client mismatch', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openHome(page);
  // Rows come from the client-side fetch, so hydration is over once one shows.
  await expect(page.locator('#currencyList > *').first()).toBeVisible();
  expect(errors.filter((m) => /hydrat|React error #4(18|23|25)/i.test(m))).toEqual([]);
});

for (const { name, id, trigger } of DIALOGS) {
  test(`${name}: Tab skips it while closed; focus goes in on open and back on close`, async ({ page }) => {
    await openHome(page);
    const dialog = page.locator(`#${id}`);
    const button = page.locator(trigger).first();

    // The button is server-rendered: press Enter until React has hydrated it.
    await expect(async () => {
      if (!(await dialog.evaluate((d: HTMLDialogElement) => d.open))) await button.press('Enter');
      expect(await dialog.evaluate((d: HTMLDialogElement) => d.open)).toBe(true);
    }).toPass();
    // On a control in the dialog, not on the <dialog> itself.
    expect(await focusIsInside(page, id)).toBe(true);
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('DIALOG');

    // The button's tooltip outlives the opening by up to 100ms, and Escape closes a tooltip first.
    await expect(page.locator('[popover]:popover-open')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).not.toHaveAttribute('open');
    await expect(button).toBeFocused();

    await button.press('Enter');
    await expect(dialog).toHaveAttribute('open');
    await page.mouse.click(3, 3);
    await expect(dialog).not.toHaveAttribute('open');
    await expect(button).toBeFocused();

    await expect(dialog).toBeHidden(); // the closing fade is over
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.locator('body').press('Home');
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      expect(await focusIsInside(page, id), `Tab ${i + 1} went into the closed dialog`).toBe(false);
    }
  });
}

// KNOWN BUG: the fallback selects a field added to <body>, which an open modal
// <dialog> makes inert, so nothing is copied while the button shows a check mark.
// `test.fail` turns red once this is fixed: change it to `test` then.
test.fail('BUG: the tip key is copied from the settings dialog even when the clipboard API refuses', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    localStorage.setItem('dawn_tip_license_key', 'TIP-1');
    navigator.clipboard.writeText = async () => { throw new DOMException('denied', 'NotAllowedError'); };
  });
  await openHome(page);
  const dialog = page.locator('#currency_list_modal');
  await expect(async () => {
    if (!(await dialog.evaluate((d: HTMLDialogElement) => d.open))) await page.locator('[data-tour="tour-list-settings"]').click();
    expect(await dialog.evaluate((d: HTMLDialogElement) => d.open)).toBe(true);
  }).toPass();
  await dialog.getByRole('tab', { name: 'Settings' }).click();
  await dialog.getByRole('button', { name: 'Copy tip license key' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('TIP-1');
});
