import { expect, test, type Page } from '@playwright/test';
import { game, putGames, putRecords } from './db';
import { expectNoA11yViolations } from './fixtures';

const T0 = new Date(2026, 11, 20, 20, 5).getTime();

async function seedReal(page: Page, id: string, pillar: 'real' | 'solo') {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
  await putGames(page, [game(id, { pillar })]);
  await putRecords(page, 'players', [
    { gameId: id, id: 'a', name: 'アリス', seat: 0 },
    { gameId: id, id: 'b', name: 'タク', seat: 1 },
    { gameId: id, id: 'c', name: 'ミオ', seat: 2 },
  ]);
  const u = (n: number, speaker: string, text: string) => ({
    id: `${id}:u${n}`,
    gameId: id,
    day: 1,
    at: T0 + n * 60_000,
    speaker,
    speakerStatus: 'known',
    text,
  });
  await putRecords(page, 'utterances', [
    u(1, 'a', '占い師COです。タクさん黒でした'),
    u(2, 'b', 'アリスさんが怪しい'),
    u(3, 'c', 'よろしくお願いします'),
  ]);
  const f = (n: number, utter: number, fact: object, status = 'confirmed') => ({
    id: `f${n}`,
    gameId: id,
    day: 1,
    at: T0 + utter * 60_000,
    fact: { day: 1, ...fact },
    status,
    sourceUtteranceId: `${id}:u${utter}`,
  });
  await putRecords(page, 'facts', [
    f(1, 1, { kind: 'co', by: 'a', role: 'seer' }),
    f(2, 1, { kind: 'divine', by: 'a', target: 'b', result: 'black' }),
    f(3, 2, { kind: 'relation', from: 'b', to: 'a', type: 'suspect' }, 'pending'),
    f(4, 2, { kind: 'talk', by: 'b', mentions: ['a'] }),
  ]);
}

const log = (page: Page) => page.getByRole('list', { name: '発言のログ' }).locator(':scope > li');

test('ログ: 日目・時刻・名前・発言とタグ、絞り込み、タグの削除と付け替え（UI-08）', async ({ page }) => {
  await seedReal(page, 'log-real', 'real');
  await page.goto('/#/game/log-real/log');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ログ');
  await expect(log(page)).toHaveCount(3);
  await expect(log(page).first()).toContainText('[1日目・20:06] アリス：占い師COです。タクさん黒でした');
  await expect(log(page).first().getByRole('list', { name: 'タグ' })).toContainText('占い師CO');
  await expect(log(page).first().getByRole('list', { name: 'タグ' })).toContainText('占い: タク 黒');
  await expect(log(page).nth(1)).toContainText('アリスを疑う（確認待ち）');
  await expect(log(page).nth(2).getByRole('list', { name: 'タグ' })).toHaveCount(0);
  await expectNoA11yViolations(page);

  // 絞り込み
  await page.getByRole('combobox', { name: 'プレイヤーで絞り込む' }).selectOption({ label: 'タク' });
  await expect(log(page)).toHaveCount(1);
  await expect(log(page).first()).toContainText('タク：アリスさんが怪しい');
  await page.getByRole('combobox', { name: 'プレイヤーで絞り込む' }).selectOption('all');

  // 削除
  await page.getByRole('button', { name: '占い師COのタグを消す' }).click();
  await expect(log(page).first().getByRole('list', { name: 'タグ' })).not.toContainText('占い師CO');

  // 付け替え
  await page.getByRole('button', { name: '占い: タク 黒を直す' }).click();
  const sheet = page.getByRole('dialog', { name: '「占い: タク 黒」の相手を直す' });
  await expect(sheet.getByRole('button')).toHaveCount(2);
  await expectNoA11yViolations(page);
  await sheet.getByRole('button', { name: 'ミオ' }).click();
  await expect(log(page).first().getByRole('list', { name: 'タグ' })).toContainText('占い: ミオ 黒');
  await expect(log(page).first().getByRole('list', { name: 'タグ' })).not.toContainText('占い: タク 黒');

  // 読み込み直しても残る
  await page.reload();
  await expect(log(page).first().getByRole('list', { name: 'タグ' })).toHaveText(/^占い: ミオ 黒/);
});

test('ソロの対局のタグは見るだけ', async ({ page }) => {
  await seedReal(page, 'log-solo', 'solo');
  await page.goto('/#/game/log-solo/log');
  await expect(page.getByText('ソロの対局のタグは見るだけです。')).toBeVisible();
  await expect(log(page)).toHaveCount(3);
  await expect(page.getByRole('button', { name: /タグを消す|を直す/ })).toHaveCount(0);
});
