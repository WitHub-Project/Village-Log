import { expect, test } from '@playwright/test';

/** PWA の最小構成（REL-02）。2回目の起動はオフラインでも表示される。 */
test('2回目の起動はオフラインでも表示される', async ({ page, context, browserName }) => {
  test.skip(
    browserName !== 'chromium',
    'Service Worker のオフラインの確かめは Chromium で行う（Playwright の対応）',
  );
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Village Log');
  // Service Worker が有効になり、事前保存が終わるまで待つ
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((r) =>
        navigator.serviceWorker.addEventListener('controllerchange', () => r(), { once: true }),
      );
    return reg.active?.state;
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Village Log');
  // 配信データも事前保存されている
  const ok = await page.evaluate(async () => (await fetch('/content/rules.v1.json')).ok);
  expect(ok).toBe(true);
  await context.setOffline(false);
});

test('Web App Manifest とアイコン（maskable を含む）', async ({ page }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBeTruthy();
  const res = await page.request.get(href!);
  const m = (await res.json()) as {
    name: string;
    display: string;
    icons: { src: string; purpose: string }[];
  };
  expect(m.name).toBe('Village Log');
  expect(m.display).toBe('standalone');
  expect(m.icons.map((i) => i.purpose)).toContain('maskable');
  for (const i of m.icons) expect((await page.request.get(i.src)).status()).toBe(200);
});
