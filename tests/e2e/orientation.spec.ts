import { expect, test, type Page } from '@playwright/test';
import { putRecords } from './db';
import { withRealSettings } from './fixtures';

const NAMES = ['たく', 'あや', 'けん', 'みお', 'りく', 'ゆい', 'そう', 'はる', 'なな'];
const seg = (text: string) => ({ text, confidence: 0.95, startMs: 0, endMs: 900 });

/** 方位センサーの擬似（iPhone の許可の問い合わせも）。 */
const sensor = (page: Page, permission: 'granted' | 'denied') =>
  page.addInitScript((p) => {
    const w = window as unknown as { DeviceOrientationEvent?: unknown };
    if (!w.DeviceOrientationEvent) w.DeviceOrientationEvent = class extends Event {};
    Object.defineProperty(w.DeviceOrientationEvent as object, 'requestPermission', {
      value: () => Promise.resolve(p),
      configurable: true,
    });
  }, permission);
const turn = (page: Page, alpha: number, beta = 1, gamma = -1) =>
  page.evaluate(
    ([a, b, g]) =>
      window.dispatchEvent(Object.assign(new Event('deviceorientation'), { alpha: a, beta: b, gamma: g })),
    [alpha, beta, gamma] as const,
  );
const seat = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name}`) });
const mid = async (page: Page, name: RegExp | string) => {
  const b = (await page.getByRole('button', { name }).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

const ROTATE = '方位で座席を回す（平らに置いたとき）';
const rotate = (page: Page, on: boolean) =>
  withRealSettings(page, (sheet) => sheet.getByRole('checkbox', { name: ROTATE }).setChecked(on));

async function startVillage(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Village Log');
  await putRecords(page, 'settings', [
    { key: 'e2eSpeechScript', value: [{ segments: [seg('占い師COします')], final: seg('占い師COします') }] },
  ]);
  await page.goto('/#/real/new');
  const inputs = page.getByRole('textbox', { name: /^席\d+.*の名前$/ });
  for (let i = 0; i < NAMES.length; i++) await inputs.nth(i).fill(NAMES[i]!);
  await page.getByRole('combobox', { name: '役職' }).selectOption('villager');
  await page.getByRole('button', { name: 'この村で始める' }).click();
  await expect(page.getByRole('region', { name: 'いまの状況' })).toContainText('1日目・議論');
}

test('平らに置いたときだけ方位で座席マップを回し、押している間は止め、回した向きでも方向スワイプで選べる（UX-03）', async ({
  page,
}) => {
  await sensor(page, 'granted');
  await startVillage(page);
  const map = page.locator('[data-rotation]');
  await expect(map).toHaveAttribute('data-rotation', '0');
  await rotate(page, true);

  await turn(page, 10); // 基準
  await turn(page, 100);
  await expect(map).toHaveAttribute('data-rotation', '90');
  // あなた（真下）は、時計回りに90°回って左に来る
  await map.scrollIntoViewIfNeeded();
  const c = await mid(page, /押して話す/);
  const you = await mid(page, /^たく/);
  expect(you.x).toBeLessThan(c.x - 50);
  expect(Math.abs(you.y - c.y)).toBeLessThan(30);

  // 傾けると回さない
  await turn(page, 190, 40, 0);
  await expect(map).toHaveAttribute('data-rotation', '90');

  // 押している間は止める。回した向きのまま、見えている あや の方へ滑らせて選べる
  const target = await mid(page, /^あや/);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await turn(page, 10);
  await expect(map).toHaveAttribute('data-rotation', '90');
  await page.mouse.move(target.x, target.y, { steps: 6 });
  await expect(seat(page, 'あや')).toHaveAttribute('data-selected', 'true');
  await page.mouse.up();
  await expect(page.getByRole('list', { name: '発言のログ' })).toContainText('あや占い師COします');

  // 離したら、また回す
  await turn(page, 40);
  await expect(map).toHaveAttribute('data-rotation', '30');
  await rotate(page, false);
  await expect(map).toHaveAttribute('data-rotation', '0');
});

test('iPhone で方位の利用が許可されなければ回さない', async ({ page }) => {
  await sensor(page, 'denied');
  await startVillage(page);
  await withRealSettings(page, async (sheet) => {
    const toggle = sheet.getByRole('checkbox', { name: ROTATE });
    await toggle.click();
    await expect(sheet.getByText('方位の利用が許可されていないため、座席は回しません。')).toBeVisible();
    await expect(toggle).not.toBeChecked();
  });
  await turn(page, 10);
  await turn(page, 100);
  await expect(page.locator('[data-rotation]')).toHaveAttribute('data-rotation', '0');
});
