import { expect, test, type Page } from '@playwright/test';
import { storedSetting } from './db';
import { expectNoA11yViolations } from './fixtures';

const NAMES = ['たく', 'あや', 'けん', 'みお', 'りく', 'ゆい', 'そう', 'はる', 'なな'];

const lowBattery = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(navigator, 'getBattery', {
      value: () => Promise.resolve({ level: 0.1, charging: false }),
    });
  });

async function startVillage(page: Page) {
  await page.goto('/#/real/new');
  await page.getByRole('radio', { name: /^記録係/ }).check();
  const inputs = page.getByRole('textbox', { name: /^席\d+.*の名前$/ });
  for (let i = 0; i < NAMES.length; i++) await inputs.nth(i).fill(NAMES[i]!);
  await page.getByRole('button', { name: 'この村で始める' }).click();
  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('1日目・議論');
}

test('電池が少ない端末では軽量モードを勧め、選ぶと手入力だけで続けられる（UX-06）', async ({ page }) => {
  await lowBattery(page);
  await startVillage(page);
  const banner = page.getByRole('region', { name: '電池' });
  await expect(banner).toContainText('電池が少なくなっています');
  await expectNoA11yViolations(page);
  await banner.getByRole('button', { name: '軽量モードにする' }).click();
  await expect(page.getByText('軽量モード（手入力だけ）。設定の画面で戻せます。')).toBeVisible();
  await expect(page.getByRole('button', { name: '音声入力はオフ' })).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: '音声入力' })).toHaveCount(0);
  await expect(banner).toHaveCount(0);

  // 手入力は使える
  await page.getByRole('group', { name: '手入力' }).getByRole('button', { name: '処刑' }).click();
  const sheet = page.getByRole('dialog', { name: '処刑を記録する' });
  await sheet.getByRole('combobox', { name: '処刑された人' }).selectOption({ label: 'そう' });
  await sheet.getByRole('button', { name: '記録する' }).click();
  await expect(page.getByRole('button', { name: /^そう/ })).toBeDisabled();

  // 設定の画面で戻せる（勧めは出さない）
  await page.goto('/#/settings');
  const card = page.getByRole('region', { name: '電池' });
  const light = card.getByRole('checkbox', { name: '軽量モード（手入力だけ。音声認識を読み込まない）' });
  await expect(light).toBeChecked();
  await expect(card).not.toContainText('電池が少なくなっています');
  await light.uncheck();
  await expect(card).toContainText('電池が少なくなっています');
});

test('軽量モードでは音声認識を読み込まない。「今はしない」で勧めを閉じる', async ({ page }) => {
  await lowBattery(page);
  await page.goto('/#/settings');
  await page.getByRole('checkbox', { name: '軽量モード（手入力だけ。音声認識を読み込まない）' }).check();
  await expect(page.getByRole('status').filter({ hasText: '軽量モードにしました' })).toBeVisible();
  const speech: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('speech')) speech.push(r.url());
  });
  await startVillage(page);
  await expect(page.getByRole('region', { name: '電池' })).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(speech).toEqual([]);

  // 軽量モードでない村: 勧めを閉じる
  await page.goto('/#/settings');
  await page.getByRole('checkbox', { name: '軽量モード（手入力だけ。音声認識を読み込まない）' }).uncheck();
  await expect.poll(() => storedSetting(page, 'lightMode')).toBe(false);
  await startVillage(page);
  // 比べるため: 軽量モードでなければ音声認識を読み込む
  await expect.poll(() => speech.length).toBeGreaterThan(0);
  await page.getByRole('region', { name: '電池' }).getByRole('button', { name: '今はしない' }).click();
  await expect(page.getByRole('region', { name: '電池' })).toHaveCount(0);
});
