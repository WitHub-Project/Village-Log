import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { putRecords } from './db';
import { choose, expectNoA11yViolations } from './fixtures';

const content = <T>(name: string) =>
  JSON.parse(readFileSync(new URL(`../../content/${name}`, import.meta.url), 'utf8')) as T;
const regs = content<{ presets: { id: string }[] }>('regulations.v1.json');
const v9 = regs.presets.find((p) => p.id === 'v9')!;
const CPU = ['taku', 'ren', 'gaku', 'sou', 'kei', 'yuma', 'haru', 'hina'];

/** 決まった設定でソロを始める（UI-04 が置く設定と同じ形）。 */
async function seed(page: Page, id: string, patch: Record<string, unknown> = {}) {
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
        yourRole: 'seer',
        characters: CPU,
        seed: 7,
        lineIntervalMs: 0,
        autoTalk: false,
        ...patch,
      },
    },
  ]);
  await page.goto(`/#/solo/${id}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ソロの対戦');
}

const chat = (page: Page) => page.getByRole('list', { name: '議論のログ' });

test('ソロの対戦: 定型ボタン・自由入力・みんなの話を聞く・再読み込みから再開・投票へ（UI-05）', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await seed(page, 'e2e-play', { lineIntervalMs: 300 });
  const status = page.getByRole('region', { name: 'いまの状況' });
  await expect(status).toContainText('1日目・議論');
  await expect(status).toContainText('あなたは占い師');
  await expect(page.getByRole('list', { name: 'プレイヤー' }).getByRole('listitem')).toHaveCount(9);
  await expectNoA11yViolations(page);

  // CO（シートで役職を選ぶ）
  await page.getByRole('button', { name: 'CO', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: '何の役職で CO する？' });
  await expect(sheet).toBeVisible();
  await expectNoA11yViolations(page);
  await sheet.getByRole('button', { name: '占い師' }).click();
  await expect(chat(page)).toContainText('占い師COします');

  // 結果報告（初日の占い結果）
  const report = page.getByRole('button', { name: /^結果報告（/ });
  await expect(report).toBeEnabled();
  await report.click();
  await expect(chat(page)).toContainText(/占いの結果、.+さんは(白|黒)でした/);
  await expect(page.getByRole('button', { name: /^結果報告/ })).toHaveCount(0);

  // 疑う（対象はタップで選ぶ）
  await page.getByRole('button', { name: '疑う', exact: true }).click();
  await page.getByRole('dialog', { name: '誰を疑う？' }).getByRole('button', { name: 'レン' }).click();
  await expect(chat(page)).toContainText('レンさんが怪しいと思います');

  // 自由入力
  await page.getByRole('textbox', { name: '自由に発言する' }).fill('ヤマトさんに投票します');
  await page.getByRole('button', { name: '送る' }).click();
  await expect(chat(page)).toContainText('ヤマトさんに投票します');

  // みんなの話を聞く: CPU が話し続け、「話を止める」で止まる
  const before = await chat(page).getByRole('listitem').count();
  await page.getByRole('button', { name: 'みんなの話を聞く' }).click();
  await expect.poll(() => chat(page).getByRole('listitem').count()).toBeGreaterThan(before + 1);
  await page.getByRole('button', { name: '話を止める' }).click();
  await expect(page.getByRole('button', { name: 'みんなの話を聞く' })).toBeEnabled();
  await page.waitForTimeout(500);
  const lines = await chat(page).getByRole('listitem').count();

  // 再読み込みしても、保存した進行から続く
  await page.reload();
  await expect(status).toContainText('1日目・議論');
  await expect(chat(page).getByRole('listitem')).toHaveCount(lines);
  await expect(chat(page)).toContainText('占い師COします');

  // 投票へ → 投票先を選ぶ
  await page.getByRole('button', { name: '投票へ' }).click();
  const vote = page.getByRole('region', { name: '投票する人を選ぶ' });
  await expect(vote).toBeVisible();
  await expectNoA11yViolations(page);
  await choose(page, '投票する人を選ぶ');
  await expect(
    page.getByRole('region', { name: /を選ぶ$/ }).or(status.filter({ hasText: '2日目' })),
  ).toBeVisible();
});

test('練習モードは推理（人狼度）を見ながら遊べる', async ({ page }) => {
  await seed(page, 'e2e-practice', { mode: 'practice', yourRole: 'villager' });
  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('練習');
  await expect(page.getByRole('meter', { name: /の人狼度 \d+%$/ })).toHaveCount(8);
});

test('CPU は「みんなの話を聞く」を押すまで話さず、押すと間をあけて1人ずつ話し続ける（UX-15・UX-18）', async ({
  page,
}) => {
  test.setTimeout(90_000);
  // 止めて始めることと話す間は、アプリの既定のまま
  await seed(page, 'e2e-interval', { lineIntervalMs: undefined, autoTalk: undefined });
  const start = page.getByRole('button', { name: 'みんなの話を聞く' });
  const hint = page.getByText('「みんなの話を聞く」で話し合いが始まります');
  await expect(start).toBeEnabled();
  await expect(hint).toBeInViewport({ ratio: 1 });
  await expect(chat(page)).toBeAttached();
  await page.waitForTimeout(3000);
  await expect(chat(page).getByRole('listitem')).toHaveCount(0);
  await page.evaluate(() => {
    const w = window as unknown as { arrivals: number[] };
    w.arrivals = [];
    const list = document.querySelector('[aria-label="議論のログ"]')!;
    new MutationObserver(() => w.arrivals.push(performance.now())).observe(list, { childList: true });
  });
  await start.click();
  await expect(hint).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { arrivals: number[] }).arrivals.length), {
      timeout: 30_000,
    })
    .toBeGreaterThanOrEqual(2);
  const [a, b] = await page.evaluate(() =>
    (window as unknown as { arrivals: number[] }).arrivals.slice(0, 2),
  );
  // いちばん短い発言（2文字）のあとでも、間は約2.5秒
  expect(b! - a!).toBeGreaterThanOrEqual(2400);
});

test('書いている間とシートを開いている間は待ち、やめると続きを話す（UX-15）', async ({ page }) => {
  test.setTimeout(60_000);
  await seed(page, 'e2e-hold', { lineIntervalMs: 400, autoTalk: true });
  const lines = () => chat(page).getByRole('listitem').count();
  const quiet = async () => {
    // 話し始めていた人の分が出てから数える
    await page.waitForTimeout(500);
    const n = await lines();
    await page.waitForTimeout(2500);
    expect(await lines()).toBe(n);
    return n;
  };
  await expect.poll(lines).toBeGreaterThan(0);
  const input = page.getByRole('textbox', { name: '自由に発言する' });
  await input.fill('ちょっと待って');
  const typed = await quiet();
  await expect(input).toBeFocused();
  await input.fill('');
  await expect.poll(lines).toBeGreaterThan(typed);

  // 話の途中でも割り込める。疑われた人か、ほかの人が反応する
  await page.getByRole('button', { name: '疑う', exact: true }).click();
  const opened = await quiet();
  await page.getByRole('dialog', { name: '誰を疑う？' }).getByRole('button', { name: 'レン' }).click();
  await expect(chat(page).getByRole('listitem').nth(opened)).toContainText('レンさんが怪しいと思います');
  await expect.poll(lines).toBeGreaterThan(opened + 1);

  await page.getByRole('button', { name: '話を止める' }).click();
  await quiet();
});

test('議論が終わると、最後に話す時間のあと投票に移る（UX-15）', async ({ page }) => {
  test.setTimeout(60_000);
  await seed(page, 'e2e-over', { lineIntervalMs: 60, autoTalk: true });
  const vote = page.getByRole('region', { name: '投票する人を選ぶ' });
  await expect(vote).toBeVisible({ timeout: 40_000 });

  // 議論を使い切っていても戻れる。話は止まっていて、すぐまた投票へ進まない（UX-12）
  await page.getByRole('button', { name: '← プレイ画面へ' }).click();
  await expect(page.getByRole('button', { name: 'みんなの話を聞く' })).toBeEnabled();
  await page.waitForTimeout(3000);
  await expect(vote).toHaveCount(0);
  await page.getByRole('button', { name: '投票へ' }).click();
  await expect(vote).toBeVisible();
});
