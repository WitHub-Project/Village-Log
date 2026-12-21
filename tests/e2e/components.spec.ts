import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './fixtures';

test('部品の見本: 表示・操作と、axe の違反0件（UI-01）', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/components.html');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('部品の見本');
  await expect(page.getByRole('img', { name: 'アリス' })).toBeVisible();
  await expectNoA11yViolations(page);

  // 押せるものは48px以上
  const small = await page.$$eval('button', (bs) =>
    bs
      .map((b) => ({ name: b.textContent || b.getAttribute('aria-label'), r: b.getBoundingClientRect() }))
      .filter((x) => x.r.width < 48 || x.r.height < 48)
      .map((x) => x.name),
  );
  expect(small).toEqual([]);

  // 背景はほぼ黒
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).toBe('rgb(10, 11, 18)');

  // タブは矢印で移る
  await page.getByRole('tab', { name: '盤面' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'ログ' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel')).toHaveText('ログの中身');
  await page.keyboard.press('End');
  await expect(page.getByRole('tab', { name: 'アドバイス' })).toBeFocused();

  // ダイアログは開いて最初のボタンに移り、Esc で閉じて元に戻る
  // キーボードで開く（WebKit はクリックでボタンにフォーカスしないので、戻り先はキーボード操作で確かめる）
  await page.getByRole('button', { name: 'ダイアログを開く' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: '投票先の確認' });
  await expect(dialog).toBeVisible();
  await expectNoA11yViolations(page);
  await expect(dialog.getByRole('button', { name: 'やめる' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'ダイアログを開く' })).toBeFocused();

  // シート
  await page.getByRole('button', { name: 'シートを開く' }).click();
  await expect(page.getByRole('dialog', { name: '定型ボタン' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: '閉じる' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();

  // 通知は最大3件、aria-live
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: '通知を出す' }).click();
  const region = page.getByRole('status');
  await expect(region).toHaveAttribute('aria-live', 'polite');
  await expect(region.locator('> div')).toHaveCount(3);
  await expect(region).toContainText('通知 5');

  // チャットは aria-live で、発言が足される
  const chat = page.getByRole('list', { name: '議論' });
  await expect(chat).toHaveAttribute('aria-live', 'polite');
  await page.getByRole('button', { name: '発言を足す' }).click();
  await expect(chat.getByRole('listitem')).toHaveCount(3);
});
