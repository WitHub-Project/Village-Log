import { expect, test, type Page } from '@playwright/test';

/**
 * アクセス解析（ADR-0015）。本番のオリジンで開いた形にして、送る中身を確かめる。
 * 本番のアドレスへの通信は手元のサーバーに、Google への通信はテストの中で受けるので、外へは出ない。
 */
test.skip(
  Boolean(process.env['E2E_BASE_URL']),
  '配信先では、本物のアナリティクスへ送ってしまうので走らせない',
);
test.use({ serviceWorkers: 'block' });

const SITE = 'https://village-log.withub.jp';

async function asProduction(page: Page, baseURL: string): Promise<string[]> {
  const hits: string[] = [];
  await page.route(`${SITE}/**`, async (route) => {
    const u = new URL(route.request().url());
    await route.fulfill({ response: await page.request.get(new URL(u.pathname, baseURL).href) });
  });
  await page.route('https://www.google-analytics.com/**', async (route) => {
    hits.push(route.request().url() + (route.request().postData() ?? ''));
    await route.fulfill({ status: 204, headers: { 'cross-origin-resource-policy': 'cross-origin' } });
  });
  return hits;
}

test('本番では、開いた画面の型だけを送る。ゲームの ID は送らない', async ({ page, baseURL }) => {
  const violations: string[] = [];
  page.on('console', (m) => {
    if (/Content.Security.Policy/i.test(m.text())) violations.push(m.text());
  });
  const hits = await asProduction(page, baseURL!);
  await page.goto(`${SITE}/`);
  await expect.poll(() => hits.length).toBe(1);
  await page.evaluate(() => (location.hash = '/game/secret-game-id/log'));
  await expect.poll(() => hits.length).toBe(2);
  const sent = hits.map((h) => new URL(h).searchParams);
  expect(sent.map((p) => p.get('dl'))).toEqual([`${SITE}/`, `${SITE}/game/:id/log`]);
  expect(sent.map((p) => p.get('_fv'))).toEqual(['1', null]);
  expect(decodeURIComponent(hits.join())).not.toContain('secret-game-id');
  expect(violations).toEqual([]);
});

test('設定で止めると、もう送らず、番号も消す', async ({ page, baseURL }) => {
  const hits = await asProduction(page, baseURL!);
  await page.goto(`${SITE}/#/settings`);
  await expect.poll(() => hits.length).toBe(1);
  await page.getByRole('checkbox', { name: 'アクセス解析に協力する' }).uncheck();
  expect(await page.evaluate(() => localStorage.getItem('village-log:analytics-client'))).toBeNull();
  await page.goto(`${SITE}/#/`);
  await expect(page.getByText('WEREWOLF GAME STRATEGY')).toBeVisible();
  await page.goto(`${SITE}/#/settings`);
  await expect(page.getByRole('checkbox', { name: 'アクセス解析に協力する' })).not.toBeChecked();
  expect(hits).toHaveLength(1);
});

test('本番のオリジンでなければ、送らず、番号も作らない', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('google')) external.push(r.url());
  });
  await page.goto('/#/settings');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('設定');
  expect(external).toEqual([]);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
});
