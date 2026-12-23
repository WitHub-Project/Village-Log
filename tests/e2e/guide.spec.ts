import { expect, test, type Page } from '@playwright/test';
import { game, putGames } from './db';
import { expectNoA11yViolations } from './fixtures';

/** 遊び方と役職ガイド（UX-21。ADR 0032）。 */
const menu = (page: Page) => page.getByRole('navigation', { name: 'メニュー' });
const h1 = (page: Page) => page.getByRole('heading', { level: 1 });

/** 横にはみ出していない。 */
const expectFits = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  ).toBeLessThanOrEqual(0);

test('遊び方: 下のメニューから開き、ルールと2つの遊び方をタブで読める', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto('/');
  await menu(page).getByRole('link', { name: '遊び方' }).click();
  await expect(h1(page)).toHaveText('遊び方');
  await expect(menu(page).getByRole('link', { name: '遊び方' })).toHaveAttribute('aria-current', 'page');

  const tabs = page.getByRole('tablist', { name: '遊び方の種類' });
  await expect(tabs.getByRole('tab')).toHaveText(['人狼のルール', '一人で遊ぶ', 'リアルで使う']);
  for (const [tab, heading, link, href] of [
    ['人狼のルール', '1日の流れ', '役職ガイドを見る', '#/roles'],
    ['一人で遊ぶ', '話すときのボタン', '一人で遊ぶ', '#/solo/new'],
    ['リアルで使う', '使う流れ', 'リアルで使う', '#/real/new'],
  ] as const) {
    await tabs.getByRole('tab', { name: tab }).click();
    const panel = page.getByRole('tabpanel', { name: tab });
    await expect(panel.getByRole('heading', { name: heading })).toBeVisible();
    await expect(panel.getByRole('link', { name: link })).toHaveAttribute('href', href);
    await expectFits(page);
    await expectNoA11yViolations(page);
  }
});

test('役職ガイド: 6つの役職の説明があり、札を押すとその役職まで送る', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/#/roles');
  await expect(h1(page)).toHaveText('役職ガイド');
  await expectFits(page);
  for (const role of ['村人', '占い師', '霊能者', '騎士', '人狼', '狂人']) {
    const card = page.getByRole('region', { name: role, exact: true });
    await expect(card.getByRole('heading', { name: 'できること' })).toBeAttached();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole('list', { name: '役職を選ぶ' }).getByRole('button', { name: role }).click();
    await expect(card).toBeFocused();
    await expect(card.getByRole('heading', { level: 2 })).toBeInViewport();
  }
  const nine = page.getByRole('row', { name: /^9人/ });
  await expect(nine.getByRole('cell')).toHaveText(['3', '1', '1', '1', '2', '1']);
  await expectNoA11yViolations(page);
});

test('下のメニューの「記録」は、ほかの画面からでもホームの過去の対局を開き、次の画面は先頭から始まる', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await page.goto('/');
  await expect(page.getByText('まだありません。')).toBeVisible();
  await putGames(
    page,
    Array.from({ length: 8 }, (_, i) =>
      game(`ended-${i}`, { status: 'ended', winner: 'wolf', startedAt: Date.UTC(2026, 11, 10 + i, 3) }),
    ),
  );
  await page.goto('/#/roles');
  await expect(h1(page)).toHaveText('役職ガイド');
  await menu(page).getByRole('link', { name: '記録' }).click();
  await expect(h1(page)).toHaveText('Village Log');
  const past = page.getByRole('region', { name: '過去の対局' });
  await expect(past).toBeFocused();
  await expect(past.getByRole('heading')).toBeInViewport();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);

  await menu(page).getByRole('link', { name: '遊び方' }).click();
  await expect(h1(page)).toHaveText('遊び方');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});
