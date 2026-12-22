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
        autoTalk: false,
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

test('議論と操作が1画面に収まり、議論の枠は入力のすぐ上にある（UX-10・UX-11）', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await start(page, 'composer-text');
  const status = page.getByRole('region', { name: 'いまの状況' });
  await expect(status).toContainText('1日目・議論');
  await expect(status).toContainText('1/3ラウンド');
  await expect(status).toContainText('あなたは人狼');
  const chat = page.getByRole('region', { name: '議論', exact: true });
  await expect(chat).toHaveCount(1);
  const talk = page.getByRole('region', { name: '発言する' });
  const input = talk.getByRole('textbox', { name: '自由に発言する' });
  // ページを送らなくても、状況から「みんなの話を聞く」までが見える
  await expect(status).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'みんなの話を聞く' })).toBeInViewport({ ratio: 1 });
  const [f, i] = await Promise.all([box(chat), box(input)]);
  expect(f.y + f.height).toBeLessThanOrEqual(i.y + 1);
  expect(i.y - (f.y + f.height)).toBeLessThan(40);
  expect(f.height).toBeGreaterThan(200);
  // 書いて送ると、すぐ上の枠に出る
  await input.fill('よろしくお願いします');
  await talk.getByRole('button', { name: '送る' }).click();
  await expect(chat.getByRole('list', { name: '議論のログ' })).toContainText('よろしくお願いします');
  await expectNoA11yViolations(page);
});

test('声で話すときは、手入力の代わりに座席マップが議論の枠の下に出る（UX-10）', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await start(page, 'composer-voice');
  await page.getByRole('button', { name: '声で話す' }).click();
  const panel = page.getByRole('region', { name: '声で話す' });
  await expect(panel.getByRole('button', { name: /押して話す/ })).toBeEnabled();
  await expect(page.getByRole('textbox', { name: '自由に発言する' })).toHaveCount(0);
  const [f, mic] = await Promise.all([
    box(page.getByRole('region', { name: '議論', exact: true })),
    box(panel.getByRole('button', { name: /押して話す/ })),
  ]);
  expect(f.y + f.height).toBeLessThanOrEqual(mic.y);
  // やめると手入力の欄へ戻る
  await page.getByRole('button', { name: '声で話すのをやめる' }).click();
  await expect(page.getByRole('textbox', { name: '自由に発言する' })).toBeVisible();
  await expectNoA11yViolations(page);
});

test('「投票へ」は左、「みんなの話を聞く」は右に広く並ぶ（UX-10）', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await start(page, 'composer-advance');
  const [next, vote] = await Promise.all([
    box(page.getByRole('button', { name: 'みんなの話を聞く' })),
    box(page.getByRole('button', { name: '投票へ' })),
  ]);
  expect(vote.x + vote.width).toBeLessThanOrEqual(next.x);
  expect(next.width).toBeGreaterThan(vote.width * 1.5);
  expect(Math.abs(next.y - vote.y)).toBeLessThan(2);
});

test('顔を押すとその人の発言と操作が出て、名乗りは上のまとめに残る（UX-11）', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await start(page, 'composer-person');
  await page.getByRole('button', { name: 'CO', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '占い師' }).click();
  const summary = page.getByRole('button', { name: /村のようす/ });
  await expect(summary).toContainText('占い師CO あなた');
  await summary.click();
  const about = page.getByRole('dialog', { name: '村のようす' });
  await expect(about.getByRole('list', { name: '名乗っている人' })).toContainText('占い師CO あなた');
  await expect(about.getByRole('list', { name: '役職の人数' })).toContainText('人狼 2人');
  await expectNoA11yViolations(page);
  await about.getByRole('button', { name: '閉じる' }).click();

  await page.getByRole('list', { name: 'プレイヤー' }).getByRole('button', { name: 'レン' }).click();
  const person = page.getByRole('dialog', { name: 'レン' });
  await expect(person).toContainText('きょうの発言');
  await expectNoA11yViolations(page);
  await person.getByRole('button', { name: '疑う' }).click();
  await expect(person).toHaveCount(0);
  await expect(page.getByRole('list', { name: '議論のログ' })).toContainText('レンさんが怪しいと思います');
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
  await expect(nav.getByRole('link')).toHaveText(['盤面', 'ログ']);

  await nav.getByRole('link', { name: 'ログ' }).click();
  await expect(page).toHaveURL(new RegExp(`#/game/${id}/log$`));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ログ');
  await expect(nav.getByRole('link')).toHaveText(['← プレイ画面へ（右へスワイプ）', '盤面']);
  await expect(nav).toContainText('プレイ画面に戻るには');
  await expectNoA11yViolations(page);
  await swipe(page, 200);
  await expect(page).toHaveURL(new RegExp(`#/solo/${id}$`));

  await nav.getByRole('link', { name: '盤面' }).click();
  await expect(page).toHaveURL(new RegExp(`#/game/${id}/board$`));
  await expect(nav.getByRole('link')).toHaveText(['← プレイ画面へ（右へスワイプ）', 'ログ']);
  await nav.getByRole('link', { name: 'ログ' }).click();
  await expect(page).toHaveURL(new RegExp(`#/game/${id}/log$`));
  await nav.getByRole('link', { name: /プレイ画面へ/ }).click();
  await expect(page).toHaveURL(new RegExp(`#/solo/${id}$`));
  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('1日目');
});
