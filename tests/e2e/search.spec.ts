import { expect, test } from '@playwright/test';
import { pageUrl, PUBLIC_PAGES } from '../../src/app/site/pages';
import { expectNoA11yViolations } from './fixtures';

/** 検索と AI に見せるページ（UX-24。ADR 0036）。 */
const guidePages = PUBLIC_PAGES.filter((p) => p.path !== '/');

test('どのページも、JavaScript なしで本文が読め、題名と正規の URL がある', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, ...(baseURL ? { baseURL } : {}) });
  const page = await context.newPage();
  for (const p of PUBLIC_PAGES) {
    const res = await page.goto(p.path);
    expect(res!.status(), p.path).toBe(200);
    await expect(page, p.path).toHaveTitle(p.title);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', pageUrl(p.path));
  }
  await page.goto('/roles');
  await expect(page.getByRole('heading', { name: '占い師' })).toBeVisible();
  await context.close();
});

test('自分の URL を直接開いても、読み直しても、同じ画面が出る', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (m) => {
    if (/Content.Security.Policy/i.test(m.text())) violations.push(m.text());
  });
  for (const p of guidePages) {
    await page.goto(p.path);
    // アプリの画面に替わっている（ビルドで入れた本文は残らない）
    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.locator('.static')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page, p.path).toHaveTitle(p.title);
  }
  await page.goto('/guide/solo');
  await expect(page.getByRole('tab', { name: '一人で遊ぶ' })).toHaveAttribute('aria-selected', 'true');
  await expectNoA11yViolations(page);
  expect(violations).toEqual([]);
});

test('前からの # のアドレスは同じ画面を開き、新しい URL に変わる。ゲームと設定は # のまま', async ({
  page,
}) => {
  await page.goto('/#/guide/real');
  await expect(page.getByRole('tab', { name: 'リアルで使う' })).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL('/guide/real');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', pageUrl('/guide/real'));

  // 読み物のページから、ゲームの画面へ移って戻れる
  await page.getByRole('tabpanel').getByRole('link', { name: 'リアルで使う' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('リアルの村の設定');
  await expect(page).toHaveURL('/#/real/new');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', pageUrl('/'));
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('遊び方');
  await expect(page).toHaveURL('/guide/real');
});

test('ホームに、このサイトの紹介と読み物へのリンクがある', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  const intro = page.getByRole('region', { name: 'Village Log とは' });
  await expect(intro).toContainText('無料のブラウザアプリ');
  await intro.getByRole('link', { name: 'CPU と遊ぶ流れ' }).click();
  await expect(page).toHaveURL('/guide/solo');
  await page.goBack();
  await intro.getByRole('link', { name: 'よくある質問' }).click();
  await expect(page.getByRole('region', { name: 'よくある質問' })).toContainText('無料で使えますか？');
});

test('robots.txt・sitemap.xml・共有の画像を配る', async ({ request }) => {
  expect(await (await request.get('/robots.txt')).text()).toContain('Sitemap: ');
  const map = await (await request.get('/sitemap.xml')).text();
  for (const p of PUBLIC_PAGES) expect(map).toContain(`<loc>${pageUrl(p.path)}</loc>`);
  const image = await request.get('/brand/og.png');
  expect(image.headers()['content-type']).toBe('image/png');
});

test('2回目からは、読み物のページもオフラインで開ける', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'オフラインの確かめは Chromium で行う（pwa.spec.ts と同じ）');
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((r) =>
        navigator.serviceWorker.addEventListener('controllerchange', () => r(), { once: true }),
      );
  });
  await context.setOffline(true);
  await page.goto('/guide/solo');
  await expect(page.getByRole('tab', { name: '一人で遊ぶ' })).toHaveAttribute('aria-selected', 'true');
  await context.setOffline(false);
});
