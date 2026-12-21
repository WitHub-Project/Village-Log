import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { putRecords } from './db';
import { expectNoA11yViolations } from './fixtures';

const v9 = (
  JSON.parse(readFileSync(new URL('../../content/regulations.v1.json', import.meta.url), 'utf8')) as {
    presets: { id: string }[];
  }
).presets.find((p) => p.id === 'v9')!;

async function start(page: Page, id: string, yourRole: string, seed = 7) {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
  await putRecords(page, 'settings', [
    {
      key: `soloSetup:${id}`,
      value: {
        id,
        regulation: v9,
        difficulty: 'easy',
        rounds: 3,
        mode: 'battle',
        yourRole,
        characters: ['taku', 'ren', 'gaku', 'sou', 'kei', 'yuma', 'haru', 'hina'],
        seed,
        lineIntervalMs: 0,
      },
    },
  ]);
  await page.goto(`/#/solo/${id}`);
  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('1日目・議論');
}

test('投票: 生存者から選び、全員の投票先と票数・処刑を発表する。夜は占う人を選ぶ（UI-06）', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await start(page, 'vote-seer', 'seer');
  await page.getByRole('button', { name: '投票へ' }).click();
  const vote = page.getByRole('region', { name: '投票する人を選ぶ' });
  await expect(vote.getByRole('button')).toHaveCount(8); // 自分以外の生存者
  await expectNoA11yViolations(page);
  await vote.getByRole('button', { name: 'レン' }).click();

  const result = page.getByRole('region', { name: '1日目の投票の結果' });
  await expect(result).toBeVisible();
  const ballots = result.getByRole('list', { name: '全員の投票先' }).getByRole('listitem');
  await expect(ballots).toHaveCount(9);
  await expect(ballots.filter({ hasText: /^あなた → レン$/ })).toHaveCount(1);
  const tally = result.getByRole('list', { name: '票数' }).getByRole('listitem');
  const counts = (await tally.allTextContents()).map((t) => Number(/(\d+)票/.exec(t)![1]));
  expect(counts.reduce((a, b) => a + b, 0)).toBe(9);
  expect([...counts].sort((a, b) => b - a)).toEqual(counts);
  if (counts[0] === counts[1]) {
    // 同数は決選投票（候補は同数の人だけ）
    const tied = counts.filter((c) => c === counts[0]).length;
    await expect(result).not.toContainText('処刑されました');
    const runoff = page.getByRole('region', { name: '投票する人を選ぶ' });
    await expect(runoff.getByRole('button')).toHaveCount(tied);
    await runoff.getByRole('button').first().click();
    await expect(page.getByRole('region', { name: '1日目の決選投票の結果' })).toBeVisible();
  } else await expect(result).toContainText(/さんが処刑されました。/);

  const night = page.getByRole('region', { name: '占う人を選ぶ' });
  await expect(night).toBeVisible();
  await expectNoA11yViolations(page);
  await night.getByRole('button').first().click();
  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('2日目');
});

test('人狼のときは、仲間の CPU の襲撃の希望を見ながら襲撃先を選ぶ', async ({ page }) => {
  test.setTimeout(60_000);
  await start(page, 'vote-wolf', 'werewolf');
  const status = page.getByRole('region', { name: 'いまの状況' });
  const mate = /仲間: (\S+)/.exec((await status.textContent()) ?? '')![1]!;
  await page.getByRole('button', { name: '投票へ' }).click();
  const vote = page.getByRole('region', { name: '投票する人を選ぶ' });
  // 仲間でない人に入れる
  await vote.getByRole('button').filter({ hasNotText: mate }).first().click();

  const attack = page.getByRole('region', { name: '襲撃する人を選ぶ' });
  await expect(attack).toBeVisible();
  const mateDead = await page
    .getByRole('list', { name: 'プレイヤー' })
    .getByRole('listitem')
    .filter({ hasText: mate })
    .filter({ hasText: '（死亡）' })
    .count();
  const wishes = attack.getByRole('list', { name: '仲間の希望' }).getByRole('listitem');
  if (mateDead) await expect(wishes).toHaveCount(0);
  else {
    await expect(wishes).toHaveCount(1);
    await expect(wishes.first()).toHaveText(new RegExp(`^${mate}の希望: \\S+$`));
    // 希望先は襲撃の候補にいる
    const target = /の希望: (\S+)$/.exec((await wishes.first().textContent()) ?? '')![1]!;
    await expect(attack.getByRole('button', { name: target })).toBeVisible();
  }
  await expectNoA11yViolations(page);
  await attack.getByRole('button').first().click();
  await expect(status).toContainText(/2日目|終了/);
});
