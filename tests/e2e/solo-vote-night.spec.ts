import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { putRecords } from './db';
import { choose, expectNoA11yViolations, wakeUp } from './fixtures';

const v9 = (
  JSON.parse(readFileSync(new URL('../../content/regulations.v1.json', import.meta.url), 'utf8')) as {
    presets: { id: string }[];
  }
).presets.find((p) => p.id === 'v9')!;

async function start(page: Page, id: string, yourRole: string, seed = 7, lineIntervalMs = 0) {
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
        lineIntervalMs,
        autoTalk: false,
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
  // 選ぶ前は決められない。顔を押しただけでは投票されず、選び直せる（UX-11）
  await expect(page.getByRole('button', { name: '相手を選んでください' })).toBeDisabled();
  await vote.getByRole('button', { name: 'ヤマト' }).click();
  await expect(page.getByRole('region', { name: 'ヤマトさんについて' })).toContainText('きょうの発言');
  await expect(vote.getByRole('button', { name: 'ヤマト' })).toHaveAttribute('aria-pressed', 'true');
  await expectNoA11yViolations(page);
  // 決める前に議論を読み返せる
  await page.getByRole('button', { name: '議論を読み返す' }).click();
  const back = page.getByRole('dialog', { name: 'ここまでの議論' });
  await expect(back).toBeVisible();
  await back.getByRole('button', { name: '閉じる' }).click();
  await choose(page, '投票する人を選ぶ', 'レン');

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
    // 決選はもう票が入っているので、議論には戻れない（UX-12）
    await expect(page.getByRole('button', { name: '← プレイ画面へ' })).toHaveCount(0);
    await choose(page, '投票する人を選ぶ');
    await expect(page.getByRole('region', { name: '1日目の決選投票の結果' })).toBeVisible();
  } else await expect(result).toContainText(/さんが処刑されました。/);

  const night = page.getByRole('region', { name: '占う人を選ぶ' });
  await expect(night).toBeVisible();
  await expect(page.getByRole('button', { name: '← プレイ画面へ' })).toHaveCount(0);
  await expectNoA11yViolations(page);
  await choose(page, '占う人を選ぶ');
  // 朝の知らせ: 昨夜のできごと・残りの人数・きのうの投票（UX-11）
  const morning = page.getByRole('dialog', { name: '朝が来ました' });
  await expect(morning).toContainText(/襲われました|襲われませんでした/);
  await expect(morning).toContainText(/残り \d 人/);
  await expect(morning).toContainText('処刑: ');
  await morning.getByText('きのうの投票を見る').click();
  await expect(morning.getByRole('list', { name: '全員の投票先' })).toBeVisible();
  await expectNoA11yViolations(page);
  await wakeUp(page);
  // 議論に戻ったら、いちばん新しい発言が見える
  const chat = page.getByRole('region', { name: '議論', exact: true });
  await expect
    .poll(() => chat.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight))
    .toBeLessThan(4);
  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('2日目');
});

test('「投票へ」を押し間違えても、投票する前なら「← プレイ画面へ」で議論に戻れる（UX-12）', async ({
  page,
}) => {
  test.setTimeout(60_000);
  // 間をあけて話させる。0 だと、止める前に議論が終わりまで進むことがある
  await start(page, 'vote-back', 'villager', 7, 1500);
  const status = page.getByRole('region', { name: 'いまの状況' });
  const log = page
    .getByRole('region', { name: '議論', exact: true })
    .getByRole('list', { name: '議論のログ' });
  await page.getByRole('button', { name: 'みんなの話を聞く' }).click();
  await expect.poll(() => log.getByRole('listitem').count()).toBeGreaterThan(0);
  // 話を止めてから、戻ったときに発言がそのままかを見る
  await page.getByRole('button', { name: '話を止める' }).click();
  await expect(page.getByRole('button', { name: 'みんなの話を聞く' })).toBeEnabled();
  await page.waitForTimeout(500);
  const said = await log.getByRole('listitem').count();
  await page.getByRole('button', { name: '投票へ' }).click();
  const vote = page.getByRole('region', { name: '投票する人を選ぶ' });
  await expect(vote).toBeVisible();
  await expect(status).toContainText('1日目・投票');
  // 顔を選んでいても、決める前なら戻れる
  await vote.getByRole('button', { name: 'ヤマト' }).click();
  const back = page.getByRole('button', { name: '← プレイ画面へ' });
  await expectNoA11yViolations(page);
  await back.click();

  // 議論の画面に、それまでの発言のまま戻る。投票はまだしていない
  await expect(vote).toHaveCount(0);
  await expect(status).toContainText('1日目・議論');
  await expect(page.getByRole('region', { name: '発言する' })).toBeVisible();
  await expect(log.getByRole('listitem')).toHaveCount(said);
  await expect(page.getByRole('button', { name: 'みんなの話を聞く' })).toBeEnabled();

  // もう一度「投票へ」から投票できる
  await page.getByRole('button', { name: '投票へ' }).click();
  await choose(page, '投票する人を選ぶ', 'レン');
  // 票の割れ方は、話を止めるまでに出た発言で変わる。同数なら決選の画面に、決まれば朝の知らせの「きのうの投票を見る」に出る
  const result = page.getByRole('region', { name: '1日目の投票の結果' });
  const morning = page.getByRole('dialog', { name: '朝が来ました' });
  await expect(async () => {
    if ((await morning.isVisible()) && !(await result.isVisible()))
      await morning.getByText('きのうの投票を見る').click();
    await expect(result.getByRole('list', { name: '全員の投票先' })).toContainText('あなた → レン', {
      timeout: 500,
    });
  }).toPass({ timeout: 10_000 });

  // 遊んでいる途中の盤面にも、いま入った票が出る（UX-14）
  await page.goto('/#/game/vote-back/board');
  const voted = page.getByRole('region', { name: '投票の結果' }).getByRole('list', { name: '1日目の投票' });
  await expect(voted.getByRole('listitem').filter({ hasText: /^レン \d票/ })).toContainText('あなた');
});

test('人狼のときは、仲間の CPU の襲撃の希望を見ながら襲撃先を選ぶ', async ({ page }) => {
  test.setTimeout(60_000);
  await start(page, 'vote-wolf', 'werewolf');
  const status = page.getByRole('region', { name: 'いまの状況' });
  const mate = /仲間: (\S+)/.exec((await status.textContent()) ?? '')![1]!;
  await page.getByRole('button', { name: '投票へ' }).click();
  const vote = page.getByRole('region', { name: '投票する人を選ぶ' });
  // 仲間でない人に入れる
  const other = await vote.getByRole('button').filter({ hasNotText: mate }).first().textContent();
  await choose(page, '投票する人を選ぶ', other!);

  const attack = page.getByRole('region', { name: '襲撃する人を選ぶ' });
  await expect(attack).toBeVisible();
  const mateDead = await page.getByText(`${mate}さんが処刑されました。`).count();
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
  await choose(page, '襲撃する人を選ぶ');
  await expect(status).toContainText(/2日目|終了/);
});
