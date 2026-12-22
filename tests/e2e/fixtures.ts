import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';

/** axe で WCAG 2.1 AA の違反がないことを確かめる。 */
export async function expectNoA11yViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    results.violations.map(
      (v) => `${v.id}: ${v.help} [${v.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}]`,
    ),
  ).toEqual([]);
}

/**
 * ソロの投票と夜の行動（UX-11）: 候補の顔を押して選び、下のボタンで決める。
 * 名前を渡さなければ先頭の人を選ぶ。選んだ人の名前を返す。
 */
export async function choose(page: Page, region: string | RegExp, name?: string): Promise<string> {
  const faces = page.getByRole('region', { name: region }).getByRole('button');
  const face = name === undefined ? faces.first() : faces.filter({ hasText: name }).first();
  const picked = (await face.textContent())!.replace(/^私/, '');
  await face.click();
  await page
    .getByRole('button', { name: new RegExp(`^${picked}さん(に投票する|を占う|を守る|を襲う)$`) })
    .click();
  return picked;
}

/** 2日目以降の朝の知らせを読んで、議論の画面へ進む。 */
export async function wakeUp(page: Page): Promise<void> {
  const morning = page.getByRole('dialog', { name: '朝が来ました' });
  await expect(morning).toBeVisible();
  await morning.getByRole('button', { name: /日目の議論へ$/ }).click();
  await expect(morning).toHaveCount(0);
}

/** リアルのプレイ画面の設定（音声入力・方位・最低輝度）を開いて触り、閉じる（UX-11）。 */
export async function withRealSettings(page: Page, act: (sheet: Locator) => Promise<void>): Promise<void> {
  await page.getByRole('button', { name: '設定', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'この画面の設定' });
  await expect(sheet).toBeVisible();
  await act(sheet);
  await sheet.getByRole('button', { name: '閉じる' }).click();
  await expect(sheet).toHaveCount(0);
}

/** リアルのプレイ画面で、手で記録するものを選ぶ（声が使えるときは「手で記録」から。UX-11）。 */
export async function record(page: Page, kind: string): Promise<void> {
  const open = page.getByRole('button', { name: '手で記録' });
  const group = page.getByRole('group', { name: '手入力' });
  await expect(open.or(group).first()).toBeVisible();
  if (await open.isVisible()) await open.click();
  await group.getByRole('button', { name: kind }).click();
}

/**
 * iPhone の Safari の下のバーが縮んだときを、画面の高さを伸ばして真似る（UX-13）。小さいほうの画面の高さ（svh）は
 * 実機ではバーが動いても変わらないので、--svh を固定する。伸ばし、縮め、
 * 下端までの長さがどちらでも変わらないことを確かめる（変わると、下端にいる画面が戻される）。
 */
export async function expectSteadyBottom(page: Page): Promise<void> {
  const small = { width: 390, height: 664 };
  await page.setViewportSize(small);
  await page.evaluate(
    (h) => document.documentElement.style.setProperty('--svh', `${h / 100}px`),
    small.height,
  );
  const toBottom = () =>
    page.evaluate(() => {
      const root = document.documentElement;
      return Math.round(root.scrollHeight - root.clientHeight);
    });
  const before = await toBottom();
  expect(before).toBeGreaterThan(0);
  for (const height of [small.height + 100, small.height]) {
    await page.setViewportSize({ width: small.width, height });
    await expect.poll(() => page.evaluate(() => window.innerHeight)).toBe(height);
    expect(Math.abs((await toBottom()) - before), `下端までの長さ（高さ ${height}）`).toBeLessThanOrEqual(1);
  }
}
