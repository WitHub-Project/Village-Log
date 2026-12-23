import { test, type Page } from '@playwright/test';
import { putRecords } from './db';
import { record } from './fixtures';
const seg = (text: string, confidence = 0.95) => ({ text, confidence, startMs: 0, endMs: 900 });
const say = (t: string, c?: number) => ({ segments: [seg(t, c)], final: seg(t, c) });
const N = ['たく', 'あや', 'けん', 'みお', 'りく', 'ゆい', 'そう', 'はる', 'なな', 'かい', 'さき', 'じん', 'とも', 'めい', 'れん'];
async function run(page: Page, tag: string, h: number, n: number, shape: string) {
  await page.setViewportSize({ width: 390, height: h });
  const shot = async (name: string) => {
    await page.evaluate(() => document.querySelector('[data-game]')?.scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(250);
    await page.screenshot({ path: `shots/${tag}-${name}.png` });
  };
  await page.goto('/');
  await page.getByRole('heading', { level: 1 }).waitFor();
  await putRecords(page, 'settings', [
    { key: 'e2eSpeechScript', value: [say('占い師COします'), say('騎士COします', 0.7), say('占い師COします')] },
  ]);
  await page.goto('/#/real/new');
  await page.getByRole('combobox', { name: '構成' }).selectOption(`v${n}`);
  const inputs = page.getByRole('textbox', { name: /^席\d+.*の名前$/ });
  for (let i = 0; i < n; i++) await inputs.nth(i).fill(N[i]!);
  await page.getByRole('radio', { name: shape }).check();
  await page.getByRole('combobox', { name: '役職' }).selectOption('villager');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `shots/${tag}-setup.png` });
  if (tag === 'a') await page.screenshot({ path: `shots/${tag}-setup-full.png`, fullPage: true });
  await page.getByRole('button', { name: 'この村で始める' }).click();
  await page.getByRole('button', { name: /押して話す/ }).waitFor();
  await page.waitForTimeout(400);
  await shot('talk0');
  const end = page.getByRole('link', { name: /ゲームを終える/ });
  const bottom = async (name: string) => {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(300);
    await page.screenshot({ path: `shots/${tag}-${name}.png` });
    console.log(name, JSON.stringify(await end.boundingBox()));
  };
  await bottom('end');
  await page.screenshot({ path: `shots/${tag}-end-full.png`, fullPage: true });
  await page.getByRole('button', { name: '設定' }).click();
  await page.getByRole('checkbox', { name: '音声入力' }).uncheck();
  await page.getByRole('button', { name: '閉じる' }).click();
  await page.waitForTimeout(800);
  await bottom('end-novoice');
  await page.screenshot({ path: `shots/${tag}-end-novoice-full.png`, fullPage: true });
}
test.use({ deviceScaleFactor: 2 });






test('a', ({ page }) => run(page, 'a', 745, 9, '円卓'));
