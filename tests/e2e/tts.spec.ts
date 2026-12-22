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

/** 読み上げの偽物（読んだ文・声・高さ・速さを記録する）。 */
const stubSpeech = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as {
      spoken: { text: string; voice?: string; pitch: number; rate: number; lang: string }[];
    };
    w.spoken = [];
    const voices = [
      { name: 'Alex', lang: 'en-US', voiceURI: 'alex' },
      { name: 'Kyoko', lang: 'ja-JP', voiceURI: 'kyoko' },
      { name: 'Otoya', lang: 'ja-JP', voiceURI: 'otoya' },
    ];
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
        speak: (u: U) =>
          w.spoken.push({
            text: u.text,
            pitch: u.pitch,
            rate: u.rate,
            lang: u.lang,
            ...(u.voice ? { voice: u.voice.voiceURI } : {}),
          }),
        cancel: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      },
    });
  });
const spoken = (page: Page) =>
  page.evaluate(
    () =>
      (
        window as unknown as {
          spoken: { text: string; voice?: string; pitch: number; rate: number; lang: string }[];
        }
      ).spoken,
  );

test('読み上げ: 設定で種類と日本語の声を選び、リアルは通知の先頭を1日1回、ソロは CPU のセリフを性格の声で読む（UX-01）', async ({
  page,
}) => {
  await stubSpeech(page);
  await page.goto('/#/settings');
  const card = page.getByRole('region', { name: '読み上げ' });
  const voice = card.getByRole('combobox', { name: '声' });
  await expect(voice.getByRole('option')).toHaveText(['自動（日本語の声）', 'Kyoko', 'Otoya']);
  await card.getByRole('checkbox', { name: /リアルの村で/ }).check();
  await voice.selectOption({ label: 'Otoya' });
  await expectNoA11yViolations(page);

  // リアルの村（支援）: アドバイスの先頭1件を読む
  await page.goto('/#/real/new');
  const inputs = page.getByRole('textbox', { name: /^席\d+.*の名前$/ });
  for (let i = 0; i < NAMES.length; i++) await inputs.nth(i).fill(NAMES[i]!);
  await page.getByRole('combobox', { name: '役職' }).selectOption('villager');
  await page.getByRole('button', { name: 'この村で始める' }).click();
  const notices = page.getByRole('region', { name: '通知' });
  await expect(notices.locator('p').first()).not.toBeEmpty();
  const head = (await notices.locator('p').first().textContent())!.replace(
    /^(聞く|整理する|主張する)\s*/,
    '',
  );
  await expect.poll(async () => (await spoken(page)).map((u) => u.text)).toContain(head);
  const first = await spoken(page);
  expect(first.find((u) => u.text === head)).toMatchObject({ lang: 'ja-JP', voice: 'otoya' });
  // 同じ日に同じ内容は2回読まない
  await record(page, 'CO');
  const sheet = page.getByRole('dialog', { name: 'COを記録する' });
  await sheet.getByRole('combobox', { name: 'CO した人' }).selectOption({ label: 'あや' });
  await sheet.getByRole('button', { name: '記録する' }).click();
  await page.waitForTimeout(500);
  expect((await spoken(page)).filter((u) => u.text === head)).toHaveLength(1);

  // ソロ: 設定で CPU のセリフを読む
  await page.goto('/#/solo/new');
  await page.getByText('くわしい設定').click();
  await page.getByRole('checkbox', { name: /CPU のセリフを読み上げる/ }).check();
  await expect
    .poll(async () => ((await storedSetting(page, 'tts')) as { solo?: boolean } | undefined)?.solo)
    .toBe(true);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
  const id = 'tts-solo';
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
        lineIntervalMs: 300,
        autoTalk: false,
      },
    },
  ]);
  await page.goto(`/#/solo/${id}`);
  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('1日目・議論');
  await page.getByRole('button', { name: 'みんなの話を聞く' }).click();
  const chat = page.getByRole('list', { name: '議論のログ' });
  await expect(chat.getByRole('listitem').first()).toBeVisible();
  const line = (await chat.getByRole('listitem').first().textContent())!;
  await expect.poll(async () => (await spoken(page)).some((u) => line.endsWith(u.text))).toBe(true);
  const cpu = (await spoken(page)).find((u) => line.endsWith(u.text));
  const voices = new Set(personalities.map((p) => `${p.voice.pitch}/${p.voice.rate}`));
  expect(voices.has(`${cpu!.pitch}/${cpu!.rate}`)).toBe(true);
});
