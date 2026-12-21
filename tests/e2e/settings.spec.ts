import { expect, test } from '@playwright/test';
import { game, putGames } from './db';
import { expectNoA11yViolations } from './fixtures';

test('設定: 慣れ・保存期間・版・大会での注意・データの削除（UI-10）', async ({ page }) => {
  await page.goto('/#/settings');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('設定');
  await expect(page.getByRole('radio', { name: /初心者/ })).toBeChecked();
  await expect(page.getByRole('combobox', { name: '対局の保存期間' })).toHaveValue('90');
  const versions = page.getByRole('region', { name: '使っている版' });
  await expect(versions).toContainText('アプリ');
  await expect(versions).toContainText('共通ライブラリ（witcore）');
  await expect(page.getByRole('region', { name: '大会での注意' })).toContainText('ツールの使用を禁止');
  await expectNoA11yViolations(page);

  // 慣れと保存期間は保存され、読み込み直しても残る
  await page.getByRole('radio', { name: /中級者/ }).check();
  await expect(page.getByRole('status')).toContainText('アドバイスの水準を変えました');
  await page.getByRole('combobox', { name: '対局の保存期間' }).selectOption('30');
  await expect(page.getByRole('status')).toContainText('保存期間を変えました');
  await page.reload();
  await expect(page.getByRole('radio', { name: /中級者/ })).toBeChecked();
  await expect(page.getByRole('combobox', { name: '対局の保存期間' })).toHaveValue('30');

  // すべて消す（確認を出してから）
  await putGames(page, [game('to-delete', { status: 'ended', winner: 'village', endedAt: Date.now() })]);
  await page.getByRole('button', { name: 'すべてのデータを消す' }).click();
  const dialog = page.getByRole('dialog', { name: 'すべてのデータを消しますか？' });
  await expect(dialog).toContainText('元に戻せません');
  await expectNoA11yViolations(page);
  await dialog.getByRole('button', { name: '消す' }).click();
  await expect(page.getByRole('status')).toContainText('すべてのデータを消しました');
  await expect(page.getByRole('radio', { name: /初心者/ })).toBeChecked();
  await page.goto('/#/');
  await expect(page.getByText('まだありません。')).toBeVisible();
});
