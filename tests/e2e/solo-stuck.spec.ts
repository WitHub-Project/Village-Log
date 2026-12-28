import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { putRecords } from './db';

const v9 = (
  JSON.parse(readFileSync(new URL('../../content/regulations.v1.json', import.meta.url), 'utf8')) as {
    presets: { id: string }[];
  }
).presets.find((p) => p.id === 'v9')!;
const seg = (text: string) => ({ text, confidence: 0.95, startMs: 0, endMs: 900 });
const say = (text: string, delayMs = 0) => ({ segments: [seg(text)], final: seg(text), delayMs });

/** 会話が止まったまま進まなくなる場面（UX-31）。 */
async function start(page: Page, id: string, script: readonly object[] = []) {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
  await putRecords(page, 'settings', [
    {
      key: `soloSetup:${id}`,
      value: {
        id,
        regulation: v9,
        difficulty: 'hard',
        rounds: 5,
        mode: 'battle',
        yourRole: 'medium',
        characters: ['taku', 'ren', 'gaku', 'sou', 'kei', 'yuma', 'haru', 'hina'],
        seed: 7,
        lineIntervalMs: 100,
        autoTalk: false,
      },
    },
    { key: 'e2eSpeechScript', value: script },
  ]);
  await page.goto(`/#/solo/${id}`);
  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('1日目・議論');
}
const lines = (page: Page) => page.getByRole('list', { name: '議論のログ' }).getByRole('listitem').count();
const listen = (page: Page) => page.getByRole('button', { name: 'みんなの話を聞く' });
/** 「みんなの話を聞く」を押すと、CPU が話す。 */
async function expectTalk(page: Page) {
  const before = await lines(page);
  await listen(page).click();
  await expect.poll(() => lines(page), { timeout: 6000 }).toBeGreaterThan(before + 1);
}
/** 声で話す欄を開き、押したままにする。 */
async function hold(page: Page) {
  await page.getByRole('button', { name: '音声入力', exact: true }).click();
  const button = page.getByRole('button', { name: /押して話す/ });
  await expect(button).toBeEnabled();
  await button.hover();
  await page.mouse.down();
  await expect(page.getByText('端末内で処理中・保存しません')).toBeVisible();
}

test('声で話している途中に投票へ進んでも、議論に戻れば話が進む', async ({ page }) => {
  await start(page, 'stuck-press', [say('話し合いを始めましょう')]);
  await hold(page);
  // 指を離す前に画面が変わり、離したことが届かない
  await page.getByRole('button', { name: '投票へ' }).evaluate((b: HTMLButtonElement) => b.click());
  await expect(page.getByRole('region', { name: '投票する人を選ぶ' })).toBeVisible();
  await page.mouse.up();
  await page.getByRole('button', { name: '← プレイ画面へ' }).click();
  await expectTalk(page);
});

test('話した言葉が文字になるのが遅くても、音声入力をやめれば話が進み、発言はあとから出る', async ({
  page,
}) => {
  await start(page, 'stuck-slow', [say('話し合いを始めましょう', 9000)]);
  await hold(page);
  await page.mouse.up();
  await expect(page.getByText('話した言葉を文字にしています…')).toBeVisible();
  await page.getByRole('button', { name: '音声入力をやめる' }).click();
  await expectTalk(page);
  // 文字になる前に投票へ進まないように止める
  await page.getByRole('button', { name: '話を止める' }).click();
  await expect(page.getByRole('list', { name: '議論のログ' })).toContainText('話し合いを始めましょう', {
    timeout: 15_000,
  });
});

test('話を進められなかったら画面で知らせ、もう一度押すと続きを話す', async ({ page }) => {
  await start(page, 'stuck-save');
  // 端末への保存が一時的に失敗する（iPhone は、アプリを切り替えて戻ったあとなどに起こすことがある）
  await page.evaluate(() => {
    const w = window as unknown as { broken: boolean };
    w.broken = true;
    // eslint-disable-next-line @typescript-eslint/unbound-method -- 下で this を付けて呼ぶ
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      if (w.broken) throw new DOMException('Connection to Indexed Database server lost', 'UnknownError');
      return put.apply(this, args);
    };
  });
  await listen(page).click();
  const alert = page.getByRole('alert').filter({ hasText: '話が進んでいません' });
  await expect(alert).toBeVisible();
  await expect(listen(page)).toBeEnabled();
  await page.evaluate(() => ((window as unknown as { broken: boolean }).broken = false));
  await expectTalk(page);
  await expect(alert).toHaveCount(0);
});

test('止めたまま話しても、続け方を示す', async ({ page }) => {
  await start(page, 'stuck-hint');
  await expectTalk(page);
  await page.getByRole('button', { name: '話を止める' }).click();
  const input = page.getByRole('textbox', { name: '自由に発言する' });
  await input.fill('よろしくお願いします');
  await page.getByRole('button', { name: '送る' }).click();
  await expect(page.getByText('「みんなの話を聞く」で話し合いが続きます')).toBeVisible();
});
