import { expect, test, type Page } from '@playwright/test';

// Provenance seam (platform-separation PS1): every rate value the page shows or
// caches carries the provider that answered. Frankfurter is the primary,
// fawazahmed0 currency-api the fallback; the "rates from" line and the
// lastGood:* localStorage cache must both name the one that actually answered.

// The PWA service worker fetches outside page.route — block it so the mocks hold.
test.use({ serviceWorkers: 'block' });

const CACHE_KEY = 'lastGood:rates:usd';

async function seedPrefs(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('currency2Display', JSON.stringify(['usd', 'eur', 'cad']));
    localStorage.setItem('currencyValue', '100');
    localStorage.setItem('baseCur', JSON.stringify('usd'));
    localStorage.setItem('language', JSON.stringify('en'));
    localStorage.setItem('tourSeen', JSON.stringify(true));
  });
}

async function mockCurrencyApi(page: Page) {
  await page.route('**/v1/currencies.json', (route) =>
    route.fulfill({ json: { usd: 'US Dollar', eur: 'Euro', cad: 'Canadian Dollar' } })
  );
  await page.route('**/v1/currencies/usd.json', (route) =>
    route.fulfill({ json: { date: '2026-07-03', usd: { usd: 1, eur: 0.9, cad: 1.4 } } })
  );
}

const cached = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), CACHE_KEY);

test('Frankfurter down: line and cache name currency-api', async ({ page }) => {
  await seedPrefs(page);
  await page.route('https://api.frankfurter.dev/**', (route) => route.abort());
  await mockCurrencyApi(page);
  await page.goto('/');

  await expect(page.locator('[data-rate-source]')).toHaveAttribute('data-rate-source', 'currency-api');
  await expect(page.locator('[data-rate-source]')).toContainText('currency-api');
  await expect.poll(() => cached(page)).toMatchObject({ source: 'currency-api', data: { usd: { eur: 0.9 } } });
});

test('Frankfurter up: line and cache name frankfurter', async ({ page }) => {
  await seedPrefs(page);
  await page.route('https://api.frankfurter.dev/v2/currencies', (route) =>
    route.fulfill({ json: [{ iso_code: 'USD', name: 'US Dollar' }, { iso_code: 'EUR', name: 'Euro' }, { iso_code: 'CAD', name: 'Canadian Dollar' }] })
  );
  await page.route('https://api.frankfurter.dev/v2/rates**', (route) =>
    route.fulfill({ json: [{ date: '2026-07-03', base: 'USD', quote: 'EUR', rate: 0.9 }, { date: '2026-07-03', base: 'USD', quote: 'CAD', rate: 1.4 }] })
  );
  await mockCurrencyApi(page);
  await page.goto('/');

  await expect(page.locator('[data-rate-source]')).toHaveAttribute('data-rate-source', 'frankfurter');
  await expect(page.locator('[data-rate-source]')).toContainText('Frankfurter');
  await expect.poll(() => cached(page)).toMatchObject({ source: 'frankfurter', data: { usd: { eur: 0.9 } } });
});

test('full outage: labelled cache is shown with its provider, legacy unlabelled cache is not', async ({ page }) => {
  await seedPrefs(page);
  await page.route('https://api.frankfurter.dev/**', (route) => route.abort());
  await page.route(/currency-api/, (route) => route.abort());
  await page.addInitScript((k) => {
    const mode = sessionStorage.getItem('mode');
    const table = { date: '2026-07-01', usd: { usd: 1, eur: 0.8, cad: 1.3 } };
    localStorage.setItem(k, JSON.stringify(mode === 'legacy' ? table : { source: 'currency-api', data: table }));
  }, CACHE_KEY);

  await page.goto('/');
  await expect(page.locator('[data-rate-source]')).toHaveAttribute('data-rate-source', 'currency-api');

  await page.evaluate(() => sessionStorage.setItem('mode', 'legacy'));
  await page.reload();
  await page.waitForLoadState('networkidle');
  // The unlabelled legacy table is dropped (readSourced), so no rates and no provenance line render.
  await expect(page.locator('[data-rate-source]')).toHaveCount(0);
});
