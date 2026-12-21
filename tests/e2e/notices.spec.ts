import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './fixtures';

test('公開前の表示: 大会での注意・プライバシー・ライセンス・版（REL-04）', async ({ page, request }) => {
  await page.goto('/');
  await expect(page.getByRole('note')).toContainText('大会や、ツールの使用を禁止している卓では使わない');
  await expect(page.getByText(/この端末の中だけで扱い、外へ送りません/)).toBeVisible();

  await page.goto('/#/settings');
  await expect(page.getByRole('region', { name: '大会での注意' })).toContainText('ツールの使用を禁止');
  await expect(page.getByRole('region', { name: 'プライバシー' })).toContainText('外へ送りません');
  await expect(page.getByRole('region', { name: '使っている版' })).toContainText(/アプリ\s*\d+\.\d+\.\d+/);
  const link = page.getByRole('link', { name: '第三者のソフトウェアのライセンス' });
  await expect(link).toHaveAttribute('href', '/THIRD_PARTY_NOTICES.txt');
  await expectNoA11yViolations(page);

  const res = await request.get('/THIRD_PARTY_NOTICES.txt');
  expect(res.status()).toBe(200);
  const text = await res.text();
  for (const name of ['preact', 'dexie', 'valibot', 'wouter-preact']) expect(text).toContain(`\n${name} `);
  expect(text).toContain('License: MIT');
});
