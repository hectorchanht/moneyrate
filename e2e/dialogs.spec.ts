import { expect, test, type Page } from '@playwright/test';

// The home page's two <dialog>s: out of the Tab order while closed, keyboard-usable while open.
test.use({ serviceWorkers: 'block' });

const DIALOGS = [
  { name: 'currency list', id: 'currency_list_modal', trigger: '[data-tour="tour-list-settings"]' },
  { name: 'rate alerts', id: 'rate_alerts_modal', trigger: 'section button.astryx-button' },
];

async function openHome(page: Page) {
  await page.addInitScript(() => localStorage.setItem('tourSeen', 'true'));
  await page.route(/currency-api|jsdelivr/, (route) => route.abort());
  await page.route(/api\.frankfurter\.dev/, (route) =>
    route.fulfill({
      json: route.request().url().includes('/currencies')
        ? ['USD', 'EUR'].map((iso_code) => ({ iso_code, name: iso_code }))
        : [{ date: '2026-12-28', base: 'USD', quote: 'EUR', rate: 0.9 }],
    })
  );
  await page.goto('/');
}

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
