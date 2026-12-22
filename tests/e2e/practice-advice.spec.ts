import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { putGames, putRecords } from './db';
import { expectNoA11yViolations } from './fixtures';

const v9 = (
  JSON.parse(readFileSync(new URL('../../content/regulations.v1.json', import.meta.url), 'utf8')) as {
    presets: { id: string }[];
  }
).presets.find((p) => p.id === 'v9')!;

async function start(page: Page, id: string, mode: 'practice' | 'battle') {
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
        mode,
        yourRole: 'seer',
        characters: ['taku', 'ren', 'gaku', 'sou', 'kei', 'yuma', 'haru', 'hina'],
        seed: 7,
        lineIntervalMs: 300,
        autoTalk: false,
      },
    },
  ]);
  await page.goto(`/#/solo/${id}`);
  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('1日目・議論');
}

test('練習モードは発言アドバイスを先頭の1件と、押すと残り（3件まで）を出し、議論が進むと選び直す（ADV-08）', async ({
  page,
}) => {
  await start(page, 'adv-practice', 'practice');
  const advice = page.getByRole('region', { name: 'アドバイス' });
  await expect(advice).toBeVisible();
  await expect(advice).toHaveAttribute('aria-live', 'polite');
  const items = advice.locator('p');
  const n = await items.count();
  expect(n).toBeGreaterThan(0);
  expect(n).toBeLessThanOrEqual(3);
  for (const t of await items.allTextContents()) {
    expect(t).toMatch(/^(聞く|整理する|主張する) /);
    expect(t).not.toMatch(/\{[^}]+\}/);
  }
  if (n > 1) {
    await expect(items.nth(1)).toBeHidden();
    await advice.getByRole('button', { name: `ほか${n - 1}件` }).click();
    await expect(items.nth(1)).toBeVisible();
  }
  await expectNoA11yViolations(page);

  const before = (await items.allTextContents()).join('|');
  await page.getByRole('button', { name: 'CO', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '占い師' }).click();
  await page.getByRole('button', { name: /^結果報告（/ }).click();
  await page.getByRole('button', { name: 'みんなの話を聞く' }).click();
  await expect.poll(async () => (await items.allTextContents()).join('|')).not.toBe(before);

  // 投票のあいだは出さない
  await page.getByRole('button', { name: '投票へ' }).click();
  await expect(page.getByRole('region', { name: '投票する人を選ぶ' })).toBeVisible();
  await expect(advice).toHaveCount(0);
});

test('対戦モードではアドバイスを出さない', async ({ page }) => {
  await start(page, 'adv-battle', 'battle');
  await expect(page.getByRole('button', { name: 'みんなの話を聞く' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'アドバイス' })).toHaveCount(0);
});

test('振り返りに「勝負どころ」を定型文で示す', async ({ page }) => {
  const fixture = JSON.parse(readFileSync(new URL('./data/review-game.json', import.meta.url), 'utf8')) as {
    game: { id: string };
    players: unknown[];
    facts: unknown[];
    secrets: unknown[];
  };
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
  await putGames(page, [fixture.game]);
  await putRecords(page, 'players', fixture.players);
  await putRecords(page, 'facts', fixture.facts);
  await putRecords(page, 'gameSecrets', fixture.secrets);
  await page.goto(`/#/game/${fixture.game.id}/review`);
  const moments = page.getByRole('region', { name: '勝負どころ', exact: true });
  await expect(moments).toBeVisible();
  const first = moments.getByRole('region', { name: /^\d+日目の勝負どころ$/ }).first();
  await expect(first.getByRole('heading', { level: 3 })).toHaveText(/^\d+日目（.+）$/);
  await expect(first.getByRole('listitem').first()).toHaveText(/^(聞く|整理する|主張する)/);
  await expectNoA11yViolations(page);
});
