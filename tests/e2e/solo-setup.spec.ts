import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './fixtures';

test('ソロの設定: 初期値・手動の構成・役職の指定・CPU の選択・始める（UI-04）', async ({ page }) => {
  await page.goto('/#/solo/new');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ソロの設定');
  const preset = page.getByRole('combobox', { name: '構成' });
  await expect(preset).toHaveValue('v9');
  await expect(page.getByText('村人3・占い師1・霊能者1・騎士1・人狼2・狂人1')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'あなたの役職' })).toHaveValue('auto');
  await expect(page.getByRole('radio', { name: '初級' })).toBeChecked();
  await expect(page.getByRole('combobox', { name: '1日の議論（ラウンド）' })).toHaveValue('5');
  await expect(page.getByRole('radio', { name: /^対戦/ })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'おまかせ' })).toBeChecked();
  await expect(page.getByRole('combobox', { name: '構成' }).locator('option')).not.toContainText(['15人村']);
  await expectNoA11yViolations(page);

  // 手動: 人狼0人は始められない
  await preset.selectOption('manual');
  await page.getByRole('spinbutton', { name: '人狼' }).fill('0');
  await expect(page.getByRole('alert')).toContainText('人狼を1人以上にしてください');
  await expect(page.getByRole('button', { name: 'この設定で始める' })).toBeDisabled();
  await page.getByRole('spinbutton', { name: '人狼' }).fill('1');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expectNoA11yViolations(page);

  // 12人村にして、占い師を指定し、CPU を自分で選ぶ（11人そろうまで始められない）
  await preset.selectOption('v12');
  await page.getByRole('combobox', { name: 'あなたの役職' }).selectOption('seer');
  await page.getByRole('radio', { name: '上級' }).check();
  await page.getByRole('combobox', { name: '1日の議論（ラウンド）' }).selectOption('3');
  await page.getByRole('radio', { name: /^練習/ }).check();
  await page.getByRole('radio', { name: '自分で選ぶ' }).check();
  await expect(page.getByRole('alert')).toContainText('CPU を11人選んでください（いま0人）');
  const boxes = page.getByRole('list', { name: 'キャラクター' }).getByRole('checkbox');
  await expect(boxes).toHaveCount(12);
  for (let i = 0; i < 11; i++) await boxes.nth(i).check();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expectNoA11yViolations(page);

  await page.getByRole('button', { name: 'この設定で始める' }).click();
  await expect(page).toHaveURL(/#\/solo\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ソロの対戦');

  // 次に開くと前回の選択が残っている
  await page.goto('/#/solo/new');
  await expect(page.getByRole('combobox', { name: '構成' })).toHaveValue('v12');
  await expect(page.getByRole('combobox', { name: 'あなたの役職' })).toHaveValue('seer');
  await expect(page.getByRole('radio', { name: '上級' })).toBeChecked();
  await expect(page.getByRole('radio', { name: /^練習/ })).toBeChecked();
});
