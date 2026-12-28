import type { Page } from '@playwright/test';

/** The home page with fixed rates and the first-run tour off. */
export async function openHome(page: Page) {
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
