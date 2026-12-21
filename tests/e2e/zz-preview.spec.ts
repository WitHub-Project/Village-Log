import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { putRecords } from './db';

// 見た目の確認用の一時的なスクリーンショット（コミットしない）
const v9 = (
  JSON.parse(readFileSync(new URL('../../content/regulations.v1.json', import.meta.url), 'utf8')) as {
    presets: { id: string }[];
  }
).presets.find((p) => p.id === 'v9')!;

test('preview', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'preview/1-home.png' });
  await page.goto('/#/solo/new');
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'preview/2-solo-setup.png' });
  await page.goto('/');
  await putRecords(page, 'settings', [
    {
      key: 'soloSetup:pv',
      value: {
        id: 'pv',
        regulation: v9,
        difficulty: 'easy',
        rounds: 3,
        mode: 'battle',
        yourRole: 'seer',
        characters: ['taku', 'ren', 'gaku', 'sou', 'kei', 'yuma', 'haru', 'hina'],
        seed: 7,
        lineIntervalMs: 0,
        nickname: 'まこも',
      },
    },
  ]);
  await page.goto('/#/solo/pv');
  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('1日目・議論');
  await page.getByRole('button', { name: '〇〇を疑う' }).click();
  await page.getByRole('dialog', { name: '誰を疑う？' }).getByRole('button', { name: 'レン' }).click();
  await page.getByRole('button', { name: '次へ' }).click();
  await expect(page.getByRole('button', { name: '次へ' })).toBeEnabled();
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'preview/3-solo-top.png' });
  await page.getByRole('region', { name: '議論' }).scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -120));
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'preview/4-solo-chat.png' });
  await page.evaluate(() => window.scrollBy(0, -60));
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'preview/5-solo-header-back.png' });
  await page
    .getByRole('list', { name: '議論のログ' })
    .getByRole('listitem')
    .filter({ hasText: 'レンさんが怪しいと思います' })
    .evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.evaluate(() => window.scrollBy(0, -10));
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'preview/6-solo-mine.png' });
});
