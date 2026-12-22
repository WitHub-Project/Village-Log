import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './fixtures';

test('ソロの設定: 初期値・手動の構成・役職の指定・CPU の選択・始める（UI-04）', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/#/solo/new');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ソロの設定');
  const size = (n: number) => page.getByRole('radio', { name: `${n}人村`, exact: true });
  await expect(size(9)).toBeChecked();
  const cast = page.getByRole('list', { name: '役職の内訳' }).getByRole('listitem');
  await expect(cast).toHaveCount(6);
  await expect(cast.first()).toContainText('村人3人');
  await expect(size(15)).toHaveCount(0);
  // よく変えるものだけが見え、残りはたたんである（UX-11）
  await expect(page.getByRole('combobox', { name: '1日の議論（ラウンド）' })).toBeHidden();
  await expectNoA11yViolations(page);
  await page.getByText('くわしい設定').click();
  await expect(page.getByRole('combobox', { name: 'あなたの役職' })).toHaveValue('auto');
  await expect(page.getByRole('radio', { name: '初級' })).toBeChecked();
  await expect(page.getByRole('combobox', { name: '1日の議論（ラウンド）' })).toHaveValue('5');
  await expect(page.getByRole('radio', { name: /^対戦/ })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'おまかせ' })).toBeChecked();
  await expectNoA11yViolations(page);

  // 手動: 人狼0人は始められない
  await page.getByRole('checkbox', { name: '役職の人数を手動で決める' }).check();
  await page.getByRole('spinbutton', { name: '人狼' }).fill('0');
  await expect(page.getByRole('alert')).toContainText('人狼を1人以上にしてください');
  await expect(page.getByRole('button', { name: /人村で始める$/ })).toBeDisabled();
  await page.getByRole('spinbutton', { name: '人狼' }).fill('1');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expectNoA11yViolations(page);

  // 12人村にして、占い師を指定し、CPU を自分で選ぶ（11人そろうまで始められない）
  await size(12).check();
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

  await page.getByRole('button', { name: '12人村で始める' }).click();
  await expect(page).toHaveURL(/#\/solo\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ソロの対戦');

  // 次に開くと前回の選択が残っている
  await page.goto('/#/solo/new');
  await expect(size(12)).toBeChecked();
  await expect(page.getByRole('combobox', { name: 'あなたの役職' })).toHaveValue('seer');
  await expect(page.getByRole('radio', { name: '上級' })).toBeChecked();
  await expect(page.getByRole('radio', { name: /^練習/ })).toBeChecked();
});
