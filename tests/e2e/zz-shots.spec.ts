import { test } from '@playwright/test';
test.use({ deviceScaleFactor: 2, viewport: { width: 390, height: 750 }, serviceWorkers: 'block' });
test('shots', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium');
  await page.goto('/#/settings');
  await page.getByRole('region', { name: 'データ' }).screenshot({ path: 'shots/settings-data.png' });
  await page.goto('/#/privacy');
  await page.getByRole('region', { name: /^1\\. / }).screenshot({ path: 'shots/privacy-1.png' });
});
