import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { putRecords } from './db';
import { expectNoA11yViolations } from './fixtures';

const v9 = (
  JSON.parse(readFileSync(new URL('../../content/regulations.v1.json', import.meta.url), 'utf8')) as {
    presets: { id: string }[];
  }
).presets.find((p) => p.id === 'v9')!;

/** 本物の音声認識（REAL-11）。`pnpm e2e:real` だけが走らせる。マイクには「私は占い師です」を繰り返し流す。 */
test('モデルを取って読み込み、押して話した声が発言のログになる。2回目は取り直さない', async ({ page }) => {
  test.setTimeout(180_000);
  const models: string[] = [];
  page.context().on('request', (r) => {
    if (r.url().includes('/models/')) models.push(r.url());
  });
  const violations: string[] = [];
  // マイクを開いた回数と、いま開いている数
  await page.addInitScript(() => {
    const w = window as unknown as { mics: MediaStreamTrack[] };
    w.mics = [];
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => {
      const s = await real(c);
      w.mics.push(...s.getAudioTracks());
      return s;
    };
  });
  const liveMics = () =>
    page.evaluate(
      () =>
        (window as unknown as { mics: MediaStreamTrack[] }).mics.filter((t) => t.readyState === 'live')
          .length,
    );
  page.on('console', (m) => {
    if (/Content.Security.Policy/i.test(m.text())) violations.push(m.text());
  });

  // 前の音声認識のモデルが端末に残っている人
  await page.goto('/');
  await page.evaluate(async () => {
    const cache = await caches.open('village-log-models-v1');
    await cache.put('/models/2c7bd08a8a99f9dd/asr/encoder.int8.onnx', new Response('前のモデル'));
  });
  await page.goto('/#/real/new');
  await page.getByRole('radio', { name: /^記録係/ }).check();
  const inputs = page.getByRole('textbox', { name: /^席\d+.*の名前$/ });
  for (let i = 0; i < 9; i++) await inputs.nth(i).fill(`人${i + 1}`);
  await page.getByRole('button', { name: 'この村で始める' }).click();

  // 開いただけでは取らない
  const setup = page.getByRole('group', { name: '音声入力の準備' });
  await expect(setup).toContainText('約31MB');
  await expect(page.getByRole('button', { name: '音声入力はオフ' })).toBeDisabled();
  await expectNoA11yViolations(page);
  expect(models).toEqual([]);
  // 前のモデルは消えている
  expect(
    await page.evaluate(async () => (await (await caches.open('village-log-models-v1')).keys()).length),
  ).toBe(0);

  await setup.getByRole('button', { name: 'モデルを保存して音声入力を始める' }).click();
  const talk = page.getByRole('button', { name: /押して話す/ });
  await expect(talk).toBeEnabled({ timeout: 90_000 });

  const speak = async (holdMs: number) => {
    // 上のヘッダー（UX-09）に隠れない位置に出す
    await talk.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    const b = (await talk.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await expect(page.getByText('端末内で処理中・保存しません', { exact: true })).toBeVisible();
    await page.waitForTimeout(holdMs);
    const released = Date.now();
    await page.mouse.up();
    return released;
  };
  const log = page.getByRole('list', { name: '発言のログ' });
  // 押す前に開いておく（話し始めが欠けないように）
  await expect.poll(liveMics).toBe(1);
  await speak(6000);
  await expect(log).toContainText('占い師です', { timeout: 20_000 });
  expect(models.length).toBeGreaterThan(0);

  // もう一度開くと、端末にあるものを使う
  const before = models.length;
  await page.reload();
  await expect(setup).toContainText('端末にあります');
  await setup.getByRole('button', { name: '音声入力を始める' }).click();
  await expect(talk).toBeEnabled({ timeout: 60_000 });
  expect(models.length).toBe(before);
  // 無音で区切れる前に離す（離してから文字にするので、待ち時間の目安になる）
  const released = await speak(2000);
  await expect(log.getByText(/占い師/)).toHaveCount(2, { timeout: 20_000 });
  console.info(`離してから表示まで: ${Date.now() - released}ms\n${await log.innerText()}`);
  expect(violations).toEqual([]);

  // 盤面へ移るとマイクを閉じる
  await page.getByRole('link', { name: '盤面' }).click();
  await expect.poll(liveMics).toBe(0);

  // ソロでも声で話せる。欄を閉じるとマイクも閉じる
  const id = 'solo-real-voice';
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
  ]);
  await page.goto(`/#/solo/${id}`);
  await page.getByRole('button', { name: '音声入力', exact: true }).click();
  const panel = page.getByRole('region', { name: '音声入力', exact: true });
  await panel.getByRole('button', { name: '音声入力を始める' }).click();
  await expect(talk).toBeEnabled({ timeout: 60_000 });
  await expect.poll(liveMics).toBe(1);
  await speak(4000);
  await expect(page.getByRole('list', { name: '議論のログ' })).toContainText('占い師です', {
    timeout: 20_000,
  });
  expect(models.length).toBe(before);
  await page.getByRole('button', { name: '音声入力をやめる' }).click();
  await expect.poll(liveMics).toBe(0);

  // 設定から消せる
  await page.goto('/#/settings');
  await expect(page.getByText(/chibi-asr-v2-int8/)).toBeVisible();
  await page.getByRole('button', { name: '音声認識のモデルを消す' }).click();
  await expect(page.getByRole('button', { name: '音声認識のモデルを消す' })).toHaveCount(0);
  expect(await page.evaluate(() => caches.has('village-log-models-v1'))).toBe(false);
});
