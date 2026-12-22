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
  await seed(page, 'e2e-play');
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
  await page.getByRole('textbox', { name: '自由に発言する' }).fill('タクさんに投票します');
  await page.getByRole('button', { name: '送る' }).click();
  await expect(chat(page)).toContainText('タクさんに投票します');

  // みんなの話を聞く: CPU が話す
  const before = await chat(page).getByRole('listitem').count();
  await page.getByRole('button', { name: 'みんなの話を聞く' }).click();
  await expect.poll(() => chat(page).getByRole('listitem').count()).toBeGreaterThan(before);
  await expect(page.getByRole('button', { name: 'みんなの話を聞く' })).toBeEnabled();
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

test('CPU のセリフは1.5秒おきに1件ずつ出る', async ({ page }) => {
  test.setTimeout(90_000);
  await seed(page, 'e2e-interval', { lineIntervalMs: 1500 });
  await expect(chat(page)).toBeAttached();
  await page.evaluate(() => {
    const w = window as unknown as { arrivals: number[] };
    w.arrivals = [];
    const list = document.querySelector('[aria-label="議論のログ"]')!;
    new MutationObserver(() => w.arrivals.push(performance.now())).observe(list, { childList: true });
  });
  await page.getByRole('button', { name: 'みんなの話を聞く' }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { arrivals: number[] }).arrivals.length), {
      timeout: 30_000,
    })
    .toBeGreaterThanOrEqual(2);
  const [a, b] = await page.evaluate(() =>
    (window as unknown as { arrivals: number[] }).arrivals.slice(0, 2),
  );
  expect(b! - a!).toBeGreaterThanOrEqual(1400);
});
