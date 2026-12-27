import { expect, test, type Page } from '@playwright/test';

// No card widens the narrowest phone (320px): the page never scrolls sideways (WCAG 2.2 SC 1.4.10).
test.use({ serviceWorkers: 'block', viewport: { width: 320, height: 640 } });

const expectNoSidewaysScroll = async (page: Page) => {
  const { scroll, spill } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    // A centred row also spills to the left, which scrollWidth does not count.
    spill: [...document.querySelectorAll('.skeleton')]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.left < 0 || r.right > 320).length,
  }));
  expect(scroll).toBeLessThanOrEqual(320);
  expect(spill).toBe(0);
};

test('chart skeleton fits 320px', async ({ page }) => {
  // Without ?q the page stays on its skeleton.
  await page.goto('/chart');
  await expect(page.locator('.skeleton').first()).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test('loaded chart fits 320px', async ({ page }) => {
  await page.route('**/api/currencyChart?**', (route) =>
    route.fulfill({
      json: {
        title: 'USD-HKD',
        data: [1, 2, 3].map((m) => ({ date: `01/0${m}/2026`, timestamp: 1767225600 + m * 2592000, value: 1234567.891 + m })),
      },
    })
  );
  await page.goto('/chart?q=USD-HKD');
  await expect(page.getByRole('heading', { name: 'USD → HKD' })).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test('api docs fit 320px', async ({ page }) => {
  await page.goto('/api-docs');
  await expect(page.getByRole('heading', { name: 'MoneyRate API', exact: true })).toBeVisible();
  await expectNoSidewaysScroll(page);
});
