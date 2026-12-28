import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { putRecords } from './db';
import { expectNoA11yViolations } from './fixtures';

const v9 = (
  JSON.parse(readFileSync(new URL('../../content/regulations.v1.json', import.meta.url), 'utf8')) as {
    presets: { id: string }[];
  }
).presets.find((p) => p.id === 'v9')!;
const seg = (text: string) => ({ text, confidence: 0.95, startMs: 0, endMs: 900 });
const say = (text: string) => ({ segments: [seg(text)], final: seg(text) });
const mid = async (page: Page, name: RegExp) => {
  await page.getByRole('button', { name: /押して話す/ }).scrollIntoViewIfNeeded();
  const panel = page.getByRole('region', { name: '音声入力', exact: true });
  const b = (await panel.getByRole('button', { name }).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

test('ソロで声で話す: スワイプした席の CPU への質問、スワイプしなければ全員への発言（UX-02）', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
  const id = 'solo-voice';
  await putRecords(page, 'settings', [
    {
      key: `soloSetup:${id}`,
      value: {
        id,
        regulation: v9,
        difficulty: 'easy',
        rounds: 3,
        mode: 'battle',
        yourRole: 'villager',
        characters: ['taku', 'ren', 'gaku', 'sou', 'kei', 'yuma', 'haru', 'hina'],
        seed: 7,
        lineIntervalMs: 0,
        autoTalk: false,
      },
    },
    {
      key: 'e2eSpeechScript',
      value: [say('あなたはどう思いますか'), say('みんなはどう思う？'), say('大和さんに投票します')],
    },
  ]);
  await page.goto(`/#/solo/${id}`);
  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('1日目・議論');

  await page.getByRole('button', { name: '音声入力', exact: true }).click();
  const panel = page.getByRole('region', { name: '音声入力', exact: true });
  await expect(panel.getByRole('button', { name: /押して話す/ })).toBeEnabled();
  await panel.scrollIntoViewIfNeeded();
  await expectNoA11yViolations(page);

  // ヤマトの方へ滑らせて質問する
  const c = await mid(page, /押して話す/);
  const taku = await mid(page, /^ヤマト/);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x + (taku.x - c.x) * 0.6, c.y + (taku.y - c.y) * 0.6, { steps: 6 });
  await expect(panel.getByRole('status')).toHaveText('端末内で処理中・保存しません');
  await page.mouse.up();
  const chat = page.getByRole('list', { name: '議論のログ' });
  await expect(chat).toContainText('あなたはどう思いますか');
  // 画面は盤面へ移らない（座席マップの上のスワイプは画面の切り替えにしない）
  await expect(page).toHaveURL(new RegExp(`#/solo/${id}$`));
  // スワイプした席の人への質問として理解する（確信度が低いので確認を求める）
  const ask = page.getByRole('group', { name: '確認' }).filter({ hasText: 'ヤマトさんへの質問' });
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'いいえ' }).click();
  await expect(ask).toHaveCount(0);

  // 滑らせなければ全員へ
  await expect(panel.getByRole('button', { name: /押して話す/ })).toBeEnabled();
  const c2 = await mid(page, /押して話す/);
  await page.mouse.move(c2.x, c2.y);
  await page.mouse.down();
  await page.waitForTimeout(100);
  await page.mouse.up();
  await expect(chat).toContainText('みんなはどう思う？');

  // 相手のいない発言なので、誰かへの質問の確認は出さない
  await page.waitForTimeout(300);
  await expect(page.getByRole('group', { name: '確認' })).toHaveCount(0);

  // 音声認識が「大和」と書いても、ヤマトさんのこととして出す（UX-32）
  await expect(panel.getByRole('button', { name: /押して話す/ })).toBeEnabled();
  const c3 = await mid(page, /押して話す/);
  await page.mouse.move(c3.x, c3.y);
  await page.mouse.down();
  await page.waitForTimeout(100);
  await page.mouse.up();
  await expect(chat).toContainText('ヤマトさんに投票します');
  await expect(chat).not.toContainText('大和');
});
