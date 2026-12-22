import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { putRecords } from './db';
import { expectNoA11yViolations } from './fixtures';

const v9 = (
  JSON.parse(readFileSync(new URL('../../content/regulations.v1.json', import.meta.url), 'utf8')) as {
    presets: { id: string }[];
  }
).presets.find((p) => p.id === 'v9')!;
const seg = (text: string) => ({ text, confidence: 0.95, startMs: 0, endMs: 900 });

/** 決まった設定でソロを始める（UI-04 が置く設定と同じ形）。 */
async function start(page: Page, id: string) {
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
        yourRole: 'werewolf',
        characters: ['taku', 'ren', 'gaku', 'sou', 'kei', 'yuma', 'haru', 'hina'],
        seed: 7,
        lineIntervalMs: 0,
      },
    },
    { key: 'e2eSpeechScript', value: [{ segments: [seg('よろしく')], final: seg('よろしく') }] },
  ]);
  await page.goto(`/#/solo/${id}`);
  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('1日目・議論');
}

async function swipe(page: Page, dx: number) {
  await page.evaluate(() => window.scrollTo(0, 0));
  const h = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
  const vw = page.viewportSize()!.width;
  const x = Math.min(h.x + h.width - 10, dx > 0 ? vw - dx - 10 : vw);
  const y = h.y + h.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + 2, { steps: 4 });
  await page.mouse.move(x + dx, y + 4, { steps: 4 });
  await page.mouse.up();
}

/** 同じスクロールの位置で測る（スクロールしないので、画面の外でもよい）。 */
const box = async (l: Locator) => (await l.boundingBox())!;

test('あなたの番は、議論の枠が手入力の欄のすぐ上に浮かび、その下にいまの状況を出す（UX-10）', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await start(page, 'composer-text');
  const talk = page.getByRole('region', { name: '発言する' });
  const chat = talk.getByRole('region', { name: '議論' });
  await expect(chat).toHaveCount(1);
  await expect(page.getByRole('region', { name: '議論' })).toHaveCount(1);
  // 枠の下に、日目・ラウンドとあなたの役職
  const frame = page.locator('[data-at="text"]');
  await expect(frame).toContainText('1日目・議論（1/3ラウンド）');
  await expect(frame).toContainText('あなたは人狼');
  // 枠は入力欄のすぐ上
  const input = talk.getByRole('textbox', { name: '自由に発言する' });
  const [f, i] = await Promise.all([box(frame), box(input)]);
  expect(f.y + f.height).toBeLessThanOrEqual(i.y + 1);
  expect(i.y - (f.y + f.height)).toBeLessThan(40);
  // 書いて送ると、浮かんだ枠に出る
  await input.fill('よろしくお願いします');
  await talk.getByRole('button', { name: '送る' }).click();
  await expect(chat.getByRole('list', { name: '議論のログ' })).toContainText('よろしくお願いします');
  await expectNoA11yViolations(page);
});

test('声で話すときは、議論の枠が座席マップ（声の入力）のすぐ上に移る（UX-10）', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await start(page, 'composer-voice');
  await page.getByRole('button', { name: '声で話す' }).click();
  const panel = page.getByRole('region', { name: '声で話す' });
  await expect(panel.getByRole('button', { name: /押して話す/ })).toBeEnabled();
  await expect(panel.getByRole('region', { name: '議論' })).toHaveCount(1);
  await expect(
    page.getByRole('region', { name: '発言する' }).getByRole('region', { name: '議論' }),
  ).toHaveCount(0);
  const frame = page.locator('[data-at="voice"]');
  await expect(frame).toContainText('1日目・議論（1/3ラウンド）');
  const [f, mic] = await Promise.all([box(frame), box(panel.getByRole('button', { name: /押して話す/ }))]);
  expect(f.y + f.height).toBeLessThanOrEqual(mic.y);
  // やめると手入力の欄の上へ戻る
  await page.getByRole('button', { name: '声で話すのをやめる' }).click();
  await expect(page.locator('[data-at="text"]')).toHaveCount(1);
  await expectNoA11yViolations(page);
});

test('「投票へ」は左、「次へ」は右に広く並ぶ（UX-10）', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await start(page, 'composer-advance');
  const [next, vote] = await Promise.all([
    box(page.getByRole('button', { name: '次へ' })),
    box(page.getByRole('button', { name: '投票へ' })),
  ]);
  expect(vote.x + vote.width).toBeLessThanOrEqual(next.x);
  expect(next.width).toBeGreaterThan(vote.width * 1.5);
  expect(Math.abs(next.y - vote.y)).toBeLessThan(2);
});

test('ソロの対戦の間だけ、ページの跳ね返りを止める（UX-10）', async ({ page }) => {
  await start(page, 'composer-bounce');
  const bounce = () => page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorY);
  await expect.poll(bounce).toBe('none');
  await page.getByRole('link', { name: 'ホームへ' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
  await expect.poll(bounce).not.toBe('none');
});

test('プレイ画面・盤面・ログは同じボタンで行き来でき、ログからは右へスワイプでもプレイ画面へ戻る（UX-10）', async ({
  page,
}) => {
  await start(page, 'composer-switch');
  const id = 'composer-switch';
  const nav = page.getByRole('navigation', { name: '画面の切り替え' });
  await expect(nav.getByRole('link')).toHaveText(['盤面へ →（左へスワイプ）', 'ログ']);

  await nav.getByRole('link', { name: 'ログ' }).click();
  await expect(page).toHaveURL(new RegExp(`#/game/${id}/log$`));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ログ');
  await expect(nav.getByRole('link')).toHaveText(['← プレイ画面へ（右へスワイプ）', '盤面']);
  await expect(nav).toContainText('プレイ画面に戻るには');
  await expectNoA11yViolations(page);
  await swipe(page, 200);
  await expect(page).toHaveURL(new RegExp(`#/solo/${id}$`));

  await nav.getByRole('link', { name: /^盤面へ/ }).click();
  await expect(page).toHaveURL(new RegExp(`#/game/${id}/board$`));
  await expect(nav.getByRole('link')).toHaveText(['← プレイ画面へ（右へスワイプ）', 'ログ']);
  await nav.getByRole('link', { name: 'ログ' }).click();
  await expect(page).toHaveURL(new RegExp(`#/game/${id}/log$`));
  await nav.getByRole('link', { name: /プレイ画面へ/ }).click();
  await expect(page).toHaveURL(new RegExp(`#/solo/${id}$`));
  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('1日目');
});
