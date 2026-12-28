import { expect, test } from '@playwright/test';

// Both top-bar menus open right under their button and inside the view, on the narrowest phone and on desktop.
test.use({ serviceWorkers: 'block' });

const MENUS = [
  { name: 'share', trigger: 'button[data-tour="tour-share"]', items: 2 },
  { name: 'language', trigger: '.astryx-scope button[aria-haspopup="menu"]', items: 30 },
];

for (const width of [320, 1280]) {
  for (const { name, trigger, items } of MENUS) {
    test(`${name} menu opens next to its button at ${width}px and closes on an outside click`, async ({ page }) => {
      await page.setViewportSize({ width, height: 640 });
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

      const menu = page.getByRole('menu');
      // The button is server-rendered: click until React has hydrated it.
      await expect(async () => {
        if (!(await menu.isVisible())) await page.locator(trigger).click();
        await expect(menu).toBeVisible({ timeout: 500 });
      }).toPass();
      await expect(menu.locator('button')).toHaveCount(items);

      const button = (await page.locator(trigger).boundingBox())!;
      const box = (await menu.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(640);
      // Next to the button: a small gap below it, and overlapping it sideways.
      const gap = box.y - (button.y + button.height);
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThanOrEqual(12);
      // Starts at the button, or as close to it as the 8px screen margin lets it.
      expect(Math.abs(box.x - Math.min(button.x, width - 8 - box.width))).toBeLessThanOrEqual(1);

      await page.mouse.click(width - 5, 630);
      await expect(menu).toHaveCount(0);
    });
  }
}
