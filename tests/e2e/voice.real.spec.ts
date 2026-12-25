import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { CHARACTER_VOICES } from '../../src/domain/voice/cast';
import { medianPitch, trackPitch } from '../../src/domain/voice/shape';
import { putRecords, storedSetting } from './db';
import { expectNoA11yViolations } from './fixtures';

const read = <T>(file: string) =>
  JSON.parse(readFileSync(new URL(`../../content/${file}`, import.meta.url), 'utf8')) as T;
const v9 = read<{ presets: { id: string }[] }>('regulations.v1.json').presets.find((p) => p.id === 'v9')!;
const characters = read<{ characters: { id: string; name: string }[] }>('characters.v1.json').characters;

interface Played {
  readonly rate: number;
  readonly seconds: number;
  readonly loudness: number;
  readonly state: string;
}
/** 鳴らした声を記録する。速く進むように、短く切って鳴らす。 */
const recordAudio = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { played: object[]; spoken: number; audio: number[][] };
    w.played = [];
    w.spoken = 0;
    w.audio = [];
    // eslint-disable-next-line @typescript-eslint/unbound-method -- 下で this を付けて呼ぶ
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function () {
      const x = this.buffer!.getChannelData(0);
      w.played.push({
        rate: this.playbackRate.value,
        seconds: this.buffer!.duration / this.playbackRate.value,
        loudness: Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length),
        state: this.context.state,
      });
      w.audio.push(Array.from(x));
      start.call(this, 0, 0, 0.2);
    };
    // 音を出せるようにするための空の読み上げ（ADR 0034）は数えない
    speechSynthesis.speak = (u) => void (w.spoken += u.text ? 1 : 0);
  });
const played = (page: Page) => page.evaluate(() => (window as unknown as { played: Played[] }).played);

const spoken = (page: Page) => page.evaluate(() => (window as unknown as { spoken: number }).spoken);
const gameOf = (id: string, characters: readonly string[]) => ({
  key: `soloSetup:${id}`,
  value: {
    id,
    regulation: v9,
    difficulty: 'easy',
    rounds: 3,
    mode: 'battle',
    yourRole: 'villager',
    characters,
    seed: 7,
    lineIntervalMs: 300,
    autoTalk: false,
  },
});
const cast = ['taku', 'ren', 'gaku', 'sou', 'kei', 'yuma', 'haru', 'hina'];

/** 本物の CPU の声（UX-25）。`pnpm e2e:real` だけが走らせる。 */
test('ソロの CPU が一人ずつ違う声で話す。設定で12人の声を試せ、2回目は通信がなくても話す', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const models: string[] = [];
  const outside: string[] = [];
  const errors: string[] = [];
  context.on('request', (r) => {
    const url = new URL(r.url());
    if (url.pathname.startsWith('/models/')) models.push(url.pathname);
    if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') outside.push(url.hostname);
  });
  page.on('console', (m) => {
    if (m.type() === 'error' || /Content.Security.Policy/i.test(m.text())) errors.push(m.text());
  });
  await recordAudio(page);

  // 選ぶときに、保存する大きさを出す。選んだだけでは取らない
  await page.goto('/#/solo/new');
  await page.getByText('くわしい設定').click();
  const box = page.getByRole('checkbox', { name: /CPU のセリフを読み上げる.*約10MB/ });
  await box.check();
  await expect
    .poll(async () => ((await storedSetting(page, 'tts')) as { solo?: boolean } | undefined)?.solo)
    .toBe(true);
  await expectNoA11yViolations(page);
  expect(models).toEqual([]);

  const id = 'solo-cast-voice';
  await putRecords(page, 'settings', [gameOf(id, cast)]);
  await page.goto(`/#/solo/${id}`);
  await page.getByRole('button', { name: 'みんなの話を聞く' }).click();
  const items = page.getByRole('list', { name: '議論のログ' }).getByRole('listitem');
  await expect.poll(async () => (await played(page)).length, { timeout: 60_000 }).toBeGreaterThan(9);
  await page.getByRole('button', { name: '話を止める' }).click();
  // 声・読み・英単語の辞書だけを取る（音声認識のモデルは取らない）
  expect(models.map((p) => p.split('/').pop()).sort()).toEqual([
    'chibi-tts-int4.gguf',
    'chibi-yomi-int4.gguf',
    'chibi-yomi-words.tsv',
  ]);
  const inGame = await played(page);
  const speakers = await items.evaluateAll((l) => l.map((e) => e.textContent));
  // 鳴らした順に、その人の声の響きになっている（はじめの方は用意の間に飛ばすことがある）
  const sizes = speakers.map(
    (t) =>
      CHARACTER_VOICES[characters.find((c) => t.includes(c.name) && cast.includes(c.id))?.id ?? '']?.size,
  );
  expect(new Set(inGame.map((p) => p.rate.toFixed(2))).size).toBeGreaterThan(3);
  for (const p of inGame) {
    expect(sizes.some((s) => s !== undefined && Math.abs(s - p.rate) < 0.001)).toBe(true);
    expect(p.seconds).toBeGreaterThan(0.4);
    expect(p.loudness).toBeGreaterThan(0.05);
    expect(p.state).toBe('running');
  }

  // 通信がなくても、保存した声で12人とも試せる
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await page.goto('/#/settings');
  await page.reload();
  const group = page.getByRole('group', { name: 'CPU の声を試す' });
  await group.getByRole('button', { name: 'タク' }).click();
  await expect.poll(async () => (await played(page)).length, { timeout: 20_000 }).toBe(1);
  await expectNoA11yViolations(page);
  await context.setOffline(true);
  await page.reload();
  for (const [i, c] of characters.entries()) {
    await group.getByRole('button', { name: c.name, exact: true }).click();
    await expect.poll(async () => (await played(page)).length, { timeout: 20_000 }).toBe(i + 1);
  }
  expect((await played(page)).map((p) => p.rate.toFixed(2))).toEqual(
    characters.map((c) => CHARACTER_VOICES[c.id]!.size.toFixed(2)),
  );
  // 鳴った声そのものの高さが、狙いどおり人ごとに違う（男性の声は約190Hz、女性の声は約460Hz に、高さの倍率を掛ける）
  const audio = await page.evaluate(() => (window as unknown as { audio: number[][] }).audio);
  for (const [i, c] of characters.entries()) {
    const v = CHARACTER_VOICES[c.id]!;
    const hz = medianPitch(trackPitch(Float32Array.from(audio[i]!), 24000)) * v.size;
    const aim = (v.voice === 'yamato' ? 190 : 460) * v.pitch;
    console.log(`${c.name}: ${Math.round(hz)}Hz（狙い ${Math.round(aim)}Hz）`);
    expect(Math.abs(12 * Math.log2(hz / aim)), c.name).toBeLessThan(3);
  }
  await context.setOffline(false);
  expect(models).toHaveLength(3);
  expect(await spoken(page)).toBe(0);
  expect(outside.filter((h) => h !== 'www.google-analytics.com')).toEqual([]);
  expect(errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|google-analytics/.test(e))).toEqual([]);

  // 全部のデータを消すと、声のモデルも消える
  await page.getByRole('button', { name: 'すべてのデータを消す' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '消す', exact: true }).click();
  await expect.poll(() => page.evaluate(() => caches.has('village-log-voices-v1'))).toBe(false);
});

test('声のモデルを取れないときは、知らせて端末の声で読む', async ({ page }) => {
  await recordAudio(page);
  await page.route('**/models/**', (r) => r.abort());
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
  await putRecords(page, 'settings', [
    gameOf('solo-no-voice', cast),
    { key: 'tts', value: { real: false, solo: true } },
  ]);
  await page.goto('/#/solo/solo-no-voice');
  await expect(page.getByText('CPU の声を用意できなかったので、端末の声で読み上げます。')).toBeVisible();
  await page.getByRole('button', { name: 'みんなの話を聞く' }).click();
  await expect.poll(() => spoken(page), { timeout: 20_000 }).toBeGreaterThan(0);
  expect(await played(page)).toEqual([]);
});
