import { expect, test, type Page } from '@playwright/test';
import { SETTINGS_TIPS } from '../../src/app/site/intro';
import { daysAgo, game, putGames, putRecords } from './db';
import { expectNoA11yViolations } from './fixtures';

test('ホーム: 2つの入口・続きから・過去の対局・役職ガイド・大会での注意（UI-03）', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
  await expect(page.getByText('まだありません。')).toBeVisible();
  await expect(page.getByRole('note')).toContainText('大会や、ツールの使用を禁止している卓では使わない');
  // 下のメニューの並び（「遊び方」は「役職ガイド」のすぐ左。UX-21）
  await expect(page.getByRole('navigation', { name: 'メニュー' }).locator('a, button')).toHaveText([
    'ホーム',
    '記録',
    '遊び方',
    '役職ガイド',
    '設定',
  ]);
  await expectNoA11yViolations(page);

  await page.getByRole('link', { name: /一人で遊ぶ/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('ソロの設定');
  await page.goBack();
  await page.getByRole('link', { name: /リアルで使う/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('リアルの村の設定');
  await page.goBack();

  await putGames(page, [
    game('playing-1'),
    game('ended-1', { status: 'ended', winner: 'wolf', startedAt: daysAgo(2) }),
    game('ended-2', {
      status: 'ended',
      winner: 'village',
      pillar: 'real',
      startedAt: daysAgo(3),
    }),
  ]);
  await page.reload();
  await expect(page.getByRole('link', { name: 'ソロの対局を続ける' })).toHaveAttribute(
    'href',
    '/#/solo/playing-1',
  );
  await expect(page.getByRole('link', { name: 'ソロの対局を続ける' })).toContainText('続きから');
  const past = page.getByRole('region', { name: '過去の対局' }).getByRole('listitem');
  await expect(past).toHaveCount(2);
  await expect(past.first()).toContainText('人狼陣営の勝ち');
  await expect(past.nth(1)).toContainText('リアル');
  await past.first().getByRole('link').click();
  await expect(page).toHaveURL(/#\/game\/ended-1\/review$/);
});

const ended = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    game(`ended-${i + 1}`, { status: 'ended', winner: 'wolf', startedAt: daysAgo(i + 1) }),
  );

test('ホームの過去の対局は新しい5局まで。それより前は「過去ログ」で見られる（UX-29）', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByText('まだありません。')).toBeVisible();
  const past = page.getByRole('region', { name: '過去の対局' });
  const toArchive = past.getByRole('link', { name: /過去ログを見る/ });
  const hrefs = (n: readonly number[]) => n.map((i) => `/#/game/ended-${i}/review`);
  const links = (list: ReturnType<Page['getByRole']>) =>
    list.getByRole('link').evaluateAll((a) => a.map((x) => x.getAttribute('href')));

  // ちょうど5局なら、過去ログへの入口は出さない
  await putGames(page, ended(5));
  await page.reload();
  await expect(past.getByRole('listitem')).toHaveCount(5);
  await expect(toArchive).toHaveCount(0);

  await putGames(page, [...ended(27), game('playing')]);
  await page.reload();
  await expect(past.getByRole('listitem')).toHaveCount(5);
  expect(await links(past.getByRole('list'))).toEqual(hrefs([1, 2, 3, 4, 5]));
  await expect(toArchive).toContainText('これより前の22局');
  await expectNoA11yViolations(page);

  await toArchive.click();
  await expect(page).toHaveURL('/#/archive');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('過去ログ');
  const items = page.getByRole('main').getByRole('listitem');
  await expect(items).toHaveCount(22);
  expect(await links(page.getByRole('main').getByRole('list'))).toEqual(
    hrefs(Array.from({ length: 22 }, (_, i) => i + 6)),
  );
  await expectNoA11yViolations(page);
  await items.last().getByRole('link').click();
  await expect(page).toHaveURL(/#\/game\/ended-27\/review$/);
  await page.goBack();
  await expect(items).toHaveCount(22);
});

test('ホームの設定の案内: 見出しの1行だけを出し、押すと開く（UX-29）', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  const tips = page.getByRole('region', { name: SETTINGS_TIPS.heading });
  // はじめは見出しだけ
  const lead = tips.getByText('音声認識（音声入力）と音声読み上げを合わせて');
  const toSettings = tips.getByRole('link', { name: '設定を開く' });
  await expect(tips.getByRole('heading', { name: SETTINGS_TIPS.heading })).toBeVisible();
  await expect(lead).toBeHidden();
  await expect(toSettings).toBeHidden();
  await expectNoA11yViolations(page);
  await tips.getByText(SETTINGS_TIPS.heading).click();
  await expect(lead).toBeVisible();
  await expectNoA11yViolations(page);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  ).toBeLessThanOrEqual(0);
  await toSettings.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('設定');
  const readout = page.getByRole('region', { name: '読み上げ' });
  await expect(readout.getByRole('checkbox', { name: /^ソロで CPU のセリフを読み上げる/ })).not.toBeChecked();
  const voice = page.getByRole('region', { name: '音声入力' });
  await expect(voice.getByRole('checkbox', { name: /^音声入力を使う（一人で遊ぶときと/ })).toBeChecked();
});

/** 端末に音声認識のモデルがあるときの、モデルの版（長くて折り返しにくい）。 */
const SPEECH_MODEL = { key: 'speechModel', value: 'reazonspeech-k2-v2-int8@291488c+silero-vad-v6.3' };

test('ホームの「設定を開く」は設定の「音声入力」まで送る。下のメニューの「設定」は先頭から（UX-30）', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/');
  await expect(page.getByText('まだありません。')).toBeVisible();
  await putRecords(page, 'settings', [SPEECH_MODEL]);
  const tips = page.getByRole('region', { name: SETTINGS_TIPS.heading });
  const voice = page.getByRole('region', { name: '音声入力' });
  const header = page.getByRole('banner');
  const fromTips = async () => {
    await tips.getByText(SETTINGS_TIPS.heading).click();
    await tips.getByRole('link', { name: '設定を開く' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('設定');
    await expect(page.getByRole('region', { name: '使っている版' })).toContainText('reazonspeech');
    // 見出しの枠が、上のヘッダー（56px）のすぐ下に、横にずれずに来る
    await expect.poll(async () => Math.round((await voice.boundingBox())!.y)).toBe(64);
    expect(Math.round((await voice.boundingBox())!.x)).toBe(16);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    ).toBeLessThanOrEqual(0);
    await expect(voice).toBeFocused();
    await expect(page.getByRole('region', { name: '読み上げ' }).getByRole('heading')).toBeInViewport();
  };
  await fromTips();
  // 戻ってもう一度押しても、同じ位置に来る
  await page.goBack();
  await fromTips();
  // 読み込んだばかりのホームからでも同じ
  await page.goto('/');
  await page.reload();
  await fromTips();

  await page.goto('/');
  await page.getByRole('navigation', { name: 'メニュー' }).getByRole('link', { name: '設定' }).click();
  await expect(voice).toBeVisible();
  await expect(header).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});
