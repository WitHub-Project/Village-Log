import { expect, test, type Page } from '@playwright/test';
import { putRecords } from './db';
import { withRealSettings } from './fixtures';

const NAMES = ['たく', 'あや', 'けん', 'みお', 'りく', 'ゆい', 'そう', 'はる', 'なな'];

/** Screen Wake Lock を記録する偽物と、画面の表示・非表示を切り替える仕掛け。 */
async function stubWakeLock(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { wake: string[]; setHidden(h: boolean): void };
    w.wake = [];
    let hidden = false;
    Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible') });
    Object.defineProperty(document, 'hidden', { get: () => hidden });
    w.setHidden = (h) => {
      hidden = h;
      document.dispatchEvent(new Event('visibilitychange'));
    };
    Object.defineProperty(navigator, 'wakeLock', {
      value: {
        request: (type: string) => {
          w.wake.push(`request:${type}`);
          let released = false;
          const listeners: (() => void)[] = [];
          return Promise.resolve({
            release: () => {
              if (!released) w.wake.push('release');
              released = true;
              for (const f of listeners) f();
              return Promise.resolve();
            },
            addEventListener: (_t: string, f: () => void) => listeners.push(f),
          });
        },
      },
    });
  });
}
const wake = (page: Page) => page.evaluate(() => (window as unknown as { wake: string[] }).wake.join(','));
const setHidden = (page: Page, h: boolean) =>
  page.evaluate((v) => (window as unknown as { setHidden(h: boolean): void }).setHidden(v), h);

test('聞き取り中は画面を点けたまま保ち、隠れたら外し、戻ったら取り直す。音声入力オフや画面を離れると外す（REAL-10）', async ({
  page,
}) => {
  await stubWakeLock(page);
  // 音声認識のエンジン（台本）がある村で確かめる
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
  await putRecords(page, 'settings', [{ key: 'e2eSpeechScript', value: [] }]);
  await page.goto('/#/real/new');
  await page.getByRole('radio', { name: /^記録係/ }).check();
  const inputs = page.getByRole('textbox', { name: /^席\d+.*の名前$/ });
  for (let i = 0; i < NAMES.length; i++) await inputs.nth(i).fill(NAMES[i]!);
  // 設定の画面では取らない
  expect(await wake(page)).toBe('');
  await page.getByRole('button', { name: 'この村で始める' }).click();
  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('1日目・議論');
  const id = /#\/real\/(.+)$/.exec(page.url())![1]!;

  await expect.poll(() => wake(page)).toBe('request:screen');
  await setHidden(page, true);
  await expect.poll(() => wake(page)).toBe('request:screen,release');
  await setHidden(page, false);
  await expect.poll(() => wake(page)).toBe('request:screen,release,request:screen');

  // 音声入力をオフにすると外す
  await withRealSettings(page, (sheet) => sheet.getByRole('checkbox', { name: '音声入力' }).uncheck());
  await expect.poll(() => wake(page)).toBe('request:screen,release,request:screen,release');
  await withRealSettings(page, (sheet) => sheet.getByRole('checkbox', { name: '音声入力' }).check());
  await expect.poll(() => wake(page)).toMatch(/,request:screen$/);

  // 盤面へ移ると外す
  await page.getByRole('link', { name: '盤面' }).click();
  await expect(page).toHaveURL(new RegExp(`#/game/${id}/board$`));
  await expect.poll(() => wake(page)).toMatch(/,release$/);
});
