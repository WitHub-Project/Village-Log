import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { putRecords, storedSetting } from './db';
import { expectNoA11yViolations, record } from './fixtures';

const v9 = (
  JSON.parse(readFileSync(new URL('../../content/regulations.v1.json', import.meta.url), 'utf8')) as {
    presets: { id: string }[];
  }
).presets.find((p) => p.id === 'v9')!;
const personalities = (
  JSON.parse(readFileSync(new URL('../../content/personalities.v1.json', import.meta.url), 'utf8')) as {
    personalities: { voice: { pitch: number; rate: number } }[];
  }
).personalities;
const NAMES = ['たく', 'あや', 'けん', 'みお', 'りく', 'ゆい', 'そう', 'はる', 'なな'];

/** iPhone の Safari が出す、同じ名前の2つの声（下は簡易版）。 */
const KYOKO = { name: 'Kyoko', lang: 'ja-JP', voiceURI: 'com.apple.voice.compact.ja-JP.Kyoko' };
const KYOKO_LITE = { name: 'Kyoko', lang: 'ja-JP', voiceURI: 'com.apple.voice.super-compact.ja-JP.Kyoko' };
const OTOYA = { name: 'Otoya', lang: 'ja-JP', voiceURI: 'otoya' };

/**
 * 読み上げの偽物（読んだ文・声・高さ・速さを記録する）。
 * iPhone の Safari と同じく、押した操作の中で一度読み始めるまでは、何も知らせずに捨てる（ADR 0034）。
 */
const stubSpeech = (page: Page, japanese: readonly (typeof KYOKO)[]) =>
  page.addInitScript((ja) => {
    const w = window as unknown as {
      spoken: { text: string; voice?: string; pitch: number; rate: number; lang: string }[];
    };
    w.spoken = [];
    const voices = [{ name: 'Alex', lang: 'en-US', voiceURI: 'alex' }, ...ja];
    let pressing = false;
    let allowed = false;
    for (const [capture, on] of [
      [true, true],
      [false, false],
    ] as const)
      window.addEventListener('click', (e) => (pressing = on && e.isTrusted), { capture });
    class U {
      lang = '';
      pitch = 1;
      rate = 1;
      voice: { voiceURI: string } | null = null;
      constructor(public text: string) {}
    }
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: U, configurable: true });
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        getVoices: () => voices,
        speak: (u: U) => {
          allowed ||= pressing;
          if (!allowed || !u.text) return;
          w.spoken.push({
            text: u.text,
            pitch: u.pitch,
            rate: u.rate,
            lang: u.lang,
            ...(u.voice ? { voice: u.voice.voiceURI } : {}),
          });
        },
        cancel: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      },
    });
  }, japanese);
const spoken = (page: Page) =>
  page.evaluate(
    () =>
      (
        window as unknown as {
          spoken: { text: string; voice?: string; pitch: number; rate: number; lang: string }[];
        }
      ).spoken,
  );

for (const [name, list] of [['one', [KYOKO, KYOKO_LITE]], ['two', [KYOKO, KYOKO_LITE, OTOYA]]] as const)
  test(`shot ${name}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubSpeech(page, list);
    await page.goto('/#/settings');
    const card = page.getByRole('region', { name: '読み上げ' });
    await expect(card).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await card.screenshot({ path: `shots/${name}.png` });
  });
