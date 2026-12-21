import { expect, test, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './fixtures';

/** ヘッダーの下端の位置（隠れていれば 0 以下）。 */
const headerBottom = (page: Page) =>
  page.getByRole('banner').evaluate((el) => el.getBoundingClientRect().bottom);

const scrollTo = (page: Page, y: number) => page.evaluate((top) => window.scrollTo(0, top), y);

test('ヘッダーにロゴがあり、下へ読み進めると隠れ、上へ戻すと現れ、ロゴでホームへ戻る（UX-09）', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto('/#/settings');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('設定');
  const header = page.getByRole('banner');
  const logo = header.getByRole('link', { name: 'Village Log（ホーム）' });
  await expect(logo).toBeVisible();
  const height = (await header.boundingBox())!.height;
  expect(height).toBeGreaterThanOrEqual(56);
  expect(height).toBeLessThan(64);
  await expectNoA11yViolations(page);

  // 確実にスクロールできる長さにする
  await page.evaluate(() => {
    document.body.style.paddingBottom = '2000px';
  });
  await scrollTo(page, 800);
  await expect.poll(() => headerBottom(page)).toBeLessThanOrEqual(1);
  await scrollTo(page, 500);
  await expect.poll(() => headerBottom(page)).toBeGreaterThanOrEqual(56);
  // 先頭近くでは常に出ている
  await scrollTo(page, 900);
  await expect.poll(() => headerBottom(page)).toBeLessThanOrEqual(1);
  await scrollTo(page, 0);
  await expect.poll(() => headerBottom(page)).toBeGreaterThanOrEqual(56);

  await logo.click();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
});
