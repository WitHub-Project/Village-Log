import { expect, test, type Page } from '@playwright/test';
import { storedSetting } from './db';
import { expectNoA11yViolations, record } from './fixtures';

const NAMES = ['たく', 'あや', 'けん', 'みお', 'りく', 'ゆい', 'そう', 'はる', 'なな'];
const ROLES: Record<string, string> = {
  たく: '人狼',
  あや: '占い師',
  けん: '霊能者',
  みお: '人狼',
  りく: '騎士',
  ゆい: '狂人',
  そう: '村人',
  はる: '村人',
  なな: '村人',
};

async function manual(page: Page, kind: string, fields: [string, string][]) {
  await record(page, kind);
  const sheet = page.getByRole('dialog', { name: `${kind}を記録する` });
  for (const [label, value] of fields)
    await sheet.getByRole('combobox', { name: label }).selectOption({ label: value });
  await sheet.getByRole('button', { name: '記録する' }).click();
  await expect(sheet).toHaveCount(0);
}

test('リアルの振り返り: ゲームの後に実際の役職を入れ、人狼度の当たり方と勝負どころ、アドバイスの「使った／役に立った」を端末内に残す（REAL-12）', async ({
  page,
}) => {
  await page.goto('/#/real/new');
  const inputs = page.getByRole('textbox', { name: /^席\d+.*の名前$/ });
  for (let i = 0; i < NAMES.length; i++) await inputs.nth(i).fill(NAMES[i]!);
  await page.getByRole('combobox', { name: '役職' }).selectOption('werewolf');
  await page.getByRole('checkbox', { name: 'みお' }).check();
  await page.getByRole('button', { name: 'この村で始める' }).click();
  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('1日目・議論');
  const id = /#\/real\/(.+)$/.exec(page.url())![1]!;

  // 1日目: 占い CO と結果、投票と処刑。2日目に襲撃
  await manual(page, 'CO', [['CO した人', 'あや']]);
  await manual(page, '占い結果', [
    ['結果を出した人', 'あや'],
    ['対象', 'そう'],
  ]);
  await page.getByRole('button', { name: '投票へ' }).click();
  await record(page, '投票');
  const votes = page.getByRole('dialog', { name: '投票を記録する' });
  for (const [voter, target] of [
    ['たく', 'そう'],
    ['あや', 'けん'],
  ] as const) {
    await votes.getByRole('combobox', { name: '投票先' }).selectOption({ label: target });
    await votes.getByRole('button', { name: voter }).click();
    await votes.getByRole('button', { name: '記録する' }).click();
  }
  await expect(votes.getByRole('status')).toContainText('2/9人');
  await votes.getByRole('button', { name: '閉じる' }).click();
  await manual(page, '処刑', [['処刑された人', 'そう']]);
  await page.getByRole('button', { name: '夜へ' }).click();
  await page.getByRole('button', { name: '2日目の朝へ' }).click();
  await manual(page, '襲撃', [['襲撃された人', 'あや']]);

  // ゲームを終える → 役職を入れる（あなたと仲間は入っている）
  const end = page.getByRole('link', { name: 'ゲームを終える（役職を入れて振り返る）' });
  // ボタンの形で、指で押せる高さがある
  await expect(end).toHaveCSS('border-top-style', 'solid');
  expect((await end.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await end.click();
  await expect(page).toHaveURL(new RegExp(`#/game/${id}/review$`));
  // 役職が出る前に確かめる（押し間違いなら戻れる）
  const gate = page.getByRole('region', { name: 'ゲームを終える' });
  await expect(gate).toContainText('あなたの役職も出ます');
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await gate.getByRole('link', { name: 'プレイに戻る' }).click();
  await expect(page).toHaveURL(new RegExp(`#/real/${id}$`));
  await page.getByRole('link', { name: 'ゲームを終える（役職を入れて振り返る）' }).click();
  await page.getByRole('button', { name: '終えて役職を入れる' }).click();
  const form = page.getByRole('region', { name: '実際の役職を入れる' });
  await expect(form.getByRole('combobox', { name: 'たくの役職' })).toHaveValue('werewolf');
  await expect(form.getByRole('combobox', { name: 'みおの役職' })).toHaveValue('werewolf');
  await expectNoA11yViolations(page);

  // 足りない・合わないと直すところを出す
  await form.getByRole('button', { name: '振り返りを見る' }).click();
  await expect(form.getByRole('alert')).toHaveText('勝った陣営を選んでください');
  await form.getByRole('radio', { name: '村人陣営' }).check();
  await form.getByRole('button', { name: '振り返りを見る' }).click();
  await expect(form.getByRole('alert')).toContainText('役職を選んでいない人がいます');
  for (const [name, role] of Object.entries(ROLES))
    await form.getByRole('combobox', { name: `${name}の役職` }).selectOption({ label: role });
  await form.getByRole('combobox', { name: 'ななの役職' }).selectOption({ label: '占い師' });
  await form.getByRole('button', { name: '振り返りを見る' }).click();
  await expect(form.getByRole('alert')).toHaveText('役職の人数が村の構成と合いません');
  await form.getByRole('combobox', { name: 'ななの役職' }).selectOption({ label: '村人' });
  await form.getByRole('button', { name: '振り返りを見る' }).click();

  // 振り返り
  await expect(form).toHaveCount(0);
  const ranking = page.getByRole('region', { name: '人狼度の当たり方' });
  await expect(ranking).toContainText('各日の人狼度の上位に、実際の人狼が入った割合');
  await expect(ranking.getByRole('row')).toHaveCount(3); // 見出しと2日
  await expect(ranking.getByRole('row').nth(1)).toContainText(/1日目.+\d\/1/);
  // 「もう一度遊ぶ」はひとりゲームの振り返りだけに出す（UX-12）
  await expect(page.getByRole('link', { name: 'もう一度遊ぶ' })).toHaveCount(0);
  await expectNoA11yViolations(page);

  // 勝負どころのアドバイスに「使った／役に立った」
  const moment = page.getByRole('region', { name: '1日目の勝負どころ' });
  const first = moment.getByRole('group', { name: /の記録$/ }).first();
  await first.getByRole('button', { name: '使った' }).click();
  await expect(first.getByRole('button', { name: '使った' })).toHaveAttribute('aria-pressed', 'true');
  await expect(first.getByRole('button', { name: '役に立った' })).toHaveAttribute('aria-pressed', 'false');
  await expect
    .poll(async () => Object.keys((await storedSetting(page, `adviceFeedback:${id}`)) ?? {}).length)
    .toBe(1);
  await page.reload();
  await expect(
    page
      .getByRole('region', { name: '1日目の勝負どころ' })
      .getByRole('group', { name: /の記録$/ })
      .first()
      .getByRole('button', { name: '使った' }),
  ).toHaveAttribute('aria-pressed', 'true');

  // ホームの「続きから」には出ない（終わった）
  await page.goto('/');
  await expect(page.getByRole('link', { name: /続きから/ })).toHaveCount(0);
});

test('記録係の村の振り返り: 誰の席も「あなた」にせず、勝負どころのアドバイスは出さない（REAL-12）', async ({
  page,
}) => {
  await page.goto('/#/real/new');
  await page.getByRole('radio', { name: /^記録係/ }).check();
  const inputs = page.getByRole('textbox', { name: /^席\d+.*の名前$/ });
  for (let i = 0; i < NAMES.length; i++) await inputs.nth(i).fill(NAMES[i]!);
  await page.getByRole('button', { name: 'この村で始める' }).click();
  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('1日目');
  await page.getByRole('link', { name: 'ゲームを終える（役職を入れて振り返る）' }).click();
  await page.getByRole('button', { name: '終えて役職を入れる' }).click();
  const form = page.getByRole('region', { name: '実際の役職を入れる' });
  await expect(form.getByRole('combobox', { name: 'たくの役職' })).toHaveValue('');
  for (const [name, role] of Object.entries(ROLES))
    await form.getByRole('combobox', { name: `${name}の役職` }).selectOption({ label: role });
  await form.getByRole('radio', { name: '人狼陣営' }).check();
  await form.getByRole('button', { name: '振り返りを見る' }).click();
  await expect(page.getByRole('region', { name: '人狼度の当たり方' })).toBeVisible();
  await expect(page.getByText('（あなた）')).toHaveCount(0);
  await expect(page.getByRole('region', { name: /勝負どころ/ })).toHaveCount(0);
  await expectNoA11yViolations(page);
});
