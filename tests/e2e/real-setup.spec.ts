import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './fixtures';

const NAMES = ['たく', 'あや', 'けん', 'みお', 'りく', 'ゆい', 'そう', 'はる', 'なな'];

test('リアルの村の設定: 構成・ルール・座席（時計回り）・モード・自分の役職と仲間、次のゲームに座席を引き継ぐ（REAL-03）', async ({
  page,
}) => {
  await page.goto('/#/real/new');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('リアルの村の設定');
  await expect(page.getByRole('combobox', { name: '構成' })).toHaveValue('v9');
  await expect(page.getByRole('radio', { name: /^支援/ })).toBeChecked();
  await expect(page.getByRole('radio', { name: '円卓' })).toBeChecked();
  const inputs = page.getByRole('textbox', { name: /^席\d+.*の名前$/ });
  await expect(inputs).toHaveCount(9);
  await expect(page.getByRole('textbox', { name: '席1（あなた）の名前' })).toBeVisible();
  await expect(page.getByTestId('seat-map').locator('[data-seat]')).toHaveCount(9);
  await expectNoA11yViolations(page);

  // 座席の図をタップすると、その席の名前に入れられる
  await page.getByTestId('seat-map').locator('[data-seat="3"]').click();
  await expect(page.getByRole('textbox', { name: '席3の名前' })).toBeFocused();

  for (let i = 0; i < NAMES.length; i++) await inputs.nth(i).fill(NAMES[i]!);
  await page.getByRole('textbox', { name: '読み（任意）' }).first().fill('タク');
  // 始めようとするまでは、まだ書いていない欄を誤りとして出さない（UX-11）
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: 'この村で始める' }).click();
  await expect(page.getByRole('alert')).toHaveText('あなたの役職を選んでください');
  await expect(page.getByRole('alert')).toBeInViewport();

  // 人狼なら仲間を選ぶ
  await page.getByRole('combobox', { name: '役職' }).selectOption('werewolf');
  await expect(page.getByRole('alert')).toHaveText('人狼の仲間を1人選んでください');
  await page.getByRole('checkbox', { name: 'みお' }).check();
  await expect(page.getByRole('alert')).toHaveCount(0);

  // ルールと形
  await page.getByRole('checkbox', { name: '同じ人を続けて守ってよい' }).check();
  await page.getByRole('radio', { name: '長机' }).check();
  await expectNoA11yViolations(page);

  // 12人村にすると席が増え、入れた名前は残る
  await page.getByRole('combobox', { name: '構成' }).selectOption('v12');
  await expect(inputs).toHaveCount(12);
  await expect(inputs.nth(8)).toHaveValue('なな');
  await expect(page.getByRole('alert')).toContainText('席10の名前を入れてください');
  await page.getByRole('combobox', { name: '構成' }).selectOption('v9');
  await expect(inputs).toHaveCount(9);
  await page.getByRole('combobox', { name: '役職' }).selectOption('werewolf');
  await page.getByRole('checkbox', { name: 'みお' }).check();
  // 構成を選び直すとルールはそのプリセットの値に戻る
  await expect(page.getByRole('checkbox', { name: '同じ人を続けて守ってよい' })).not.toBeChecked();
  await page.getByRole('checkbox', { name: '同じ人を続けて守ってよい' }).check();

  await page.getByRole('button', { name: 'この村で始める' }).click();
  await expect(page).toHaveURL(/#\/real\/[0-9a-f-]{36}$/);
  const id = /#\/real\/(.+)$/.exec(page.url())![1]!;

  // 盤面に座席の順で出る
  await page.goto(`/#/game/${id}/board`);
  await expect(page.getByRole('list', { name: 'プレイヤー' }).getByRole('listitem').first()).toContainText(
    'たく（あなた）',
  );
  await expect(page.getByRole('list', { name: 'プレイヤー' }).getByRole('listitem')).toHaveCount(9);

  // 次のゲーム: 座席・形・ルールは引き継ぎ、役職は選び直す
  await page.goto('/#/real/new');
  await expect(page.getByRole('textbox', { name: '席1（あなた）の名前' })).toHaveValue('たく');
  await expect(inputs.nth(8)).toHaveValue('なな');
  await expect(page.getByRole('radio', { name: '長机' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: '同じ人を続けて守ってよい' })).toBeChecked();
  await expect(page.getByRole('combobox', { name: '役職' })).toHaveValue('');

  // 記録係は役職を聞かない
  await page.getByRole('radio', { name: /^記録係/ }).check();
  await expect(page.getByRole('region', { name: 'あなたの役職' })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: '席1（最初の人）の名前' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});
