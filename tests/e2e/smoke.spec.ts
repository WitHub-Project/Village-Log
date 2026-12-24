import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './fixtures';

test('トップ画面にアプリ名が出る', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/^Village Log｜/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Village Log');
  await expectNoA11yViolations(page);
});
