import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { game, putGames, putRecords } from './db';
import { expectNoA11yViolations } from './fixtures';

/** 終わったソロの9人村（scripts/e2e/review-fixture.ts が作る。人狼陣営の勝ち、あなたは狂人）。 */
const fixture = JSON.parse(readFileSync(new URL('./data/review-game.json', import.meta.url), 'utf8')) as {
  game: { id: string };
  players: { name: string; role: string }[];
  facts: unknown[];
  secrets: unknown[];
};

test('振り返り: 全員の役職・人狼度の推移・当たり外れ・戦績（UI-09）', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
  await putGames(page, [fixture.game]);
  await putRecords(page, 'players', fixture.players);
  await putRecords(page, 'facts', fixture.facts);
  await putRecords(page, 'gameSecrets', fixture.secrets);
  await putRecords(page, 'soloStats', [
    { role: 'madman', difficulty: 'easy', games: 3, wins: 2 },
    { role: 'seer', difficulty: 'normal', games: 1, wins: 0 },
  ]);

  await page.goto(`/#/game/${fixture.game.id}/review`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('振り返り');
  await expect(page.getByRole('region', { name: '結果' })).toHaveText(/人狼陣営の勝ち（あなたの勝ち）/);

  const roles = page.getByRole('region', { name: '全員の役職' }).getByRole('row');
  await expect(roles).toHaveCount(10);
  await expect(roles.nth(1)).toContainText('あなた（あなた）');
  await expect(roles.nth(1)).toContainText('狂人');
  await expect(page.getByRole('region', { name: '全員の役職' })).toContainText('人狼');

  const chart = page.getByRole('img', { name: /^日ごとの人狼度/ });
  await expect(chart).toBeVisible();
  await expect(chart.locator('polyline')).toHaveCount(8);
  await expect(page.getByRole('region', { name: '人狼度の推移' }).getByRole('listitem')).toHaveCount(8);

  const votes = page.getByRole('region', { name: '投票の当たり・外れ' });
  await expect(votes).toContainText(/当たり: \d+%/);
  await expect(votes.getByText(/^(当たり|外れ)$/).first()).toBeVisible();
  await expect(
    page.getByRole('region', { name: '人狼はどう見えていたか' }).getByRole('listitem'),
  ).toHaveCount(2);

  const stats = page.getByRole('region', { name: '戦績' });
  await expect(stats).toContainText('全体: 4戦 2勝（勝率 50%）');
  await expect(stats.getByRole('row')).toHaveCount(3);
  await expectNoA11yViolations(page);

  // 振り返りから、そのまま新しいひとりゲームを始められる（UX-12）
  await page.getByRole('link', { name: 'もう一度遊ぶ' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ソロの設定');

  // 進行中・ない対局
  await putGames(page, [game('still-playing')]);
  await page.goto('/#/game/still-playing/review');
  await expect(page.getByRole('alert')).toHaveText(/まだ終わっていません/);
  await page.goto('/#/game/nothing/review');
  await expect(page.getByRole('alert')).toHaveText('この対局は見つかりません。');
});
