import { expect, test } from '@playwright/test';
import { game, putGames } from './db';
import { expectNoA11yViolations } from './fixtures';

test('ホーム: 2つの入口・続きから・過去の対局・役職ガイド・大会での注意（UI-03）', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
  await expect(page.getByText('まだありません。')).toBeVisible();
  await expect(page.getByRole('note')).toContainText('大会や、ツールの使用を禁止している卓では使わない');
  // 下のメニューの並び（「遊び方」は「役職ガイド」のすぐ左。UX-21）
  await expect(page.getByRole('navigation', { name: 'メニュー' }).locator('a, button')).toHaveText([
    'ホーム',
    '記録',
    '遊び方',
    '役職ガイド',
    '設定',
  ]);
  await expectNoA11yViolations(page);

  await page.getByRole('link', { name: /一人で遊ぶ/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ソロの設定');
  await page.goBack();
  await page.getByRole('link', { name: /リアルで使う/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('リアルの村の設定');
  await page.goBack();

  await putGames(page, [
    game('playing-1'),
    game('ended-1', { status: 'ended', winner: 'wolf', startedAt: Date.UTC(2026, 11, 19, 3) }),
    game('ended-2', {
      status: 'ended',
      winner: 'village',
      pillar: 'real',
      startedAt: Date.UTC(2026, 11, 18, 3),
    }),
  ]);
  await page.reload();
  await expect(page.getByRole('link', { name: 'ソロの対局を続ける' })).toHaveAttribute(
    'href',
    '#/solo/playing-1',
  );
  await expect(page.getByRole('link', { name: 'ソロの対局を続ける' })).toContainText('続きから');
  const past = page.getByRole('region', { name: '過去の対局' }).getByRole('listitem');
  await expect(past).toHaveCount(2);
  await expect(past.first()).toContainText('人狼陣営の勝ち');
  await expect(past.nth(1)).toContainText('リアル');
  await past.first().getByRole('link').click();
  await expect(page).toHaveURL(/#\/game\/ended-1\/review$/);
});
