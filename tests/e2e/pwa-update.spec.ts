import { expect, test, type Page } from '@playwright/test';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, resolve } from 'node:path';

/**
 * 新しい版への切り替え（UX-33。ADR 0043）。配るものを途中で差し替えて、開いている画面が新しい版になるかを見る。
 * 前の版のままだと、本番から消えたモデルを取りに行って失敗する。
 */
const dist = resolve(import.meta.dirname, '../../dist');
const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
};
/** UX-33 より前の版と同じ動き: 画面は保存したものを出し、更新は待たせるだけで、何も答えない。 */
const OLD_PAGE = `<!doctype html><h1>前の版</h1><script>navigator.serviceWorker.register('/sw.js')</script>`;
const OLD_SW = `
self.addEventListener('install', (e) => e.waitUntil(caches.open('old').then((c) => c.add('/'))));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.mode === 'navigate') e.respondWith(caches.match('/', { cacheName: 'old' }));
});`;

let server: Server;
let base: string;
/** 0 は UX-33 より前の版、1 からは今のビルド（番号が変わると sw.js の中身が変わる）。 */
let version: number;

test.beforeEach(async () => {
  version = 1;
  server = createServer((req, res) => {
    const { pathname } = new URL(req.url ?? '/', 'http://localhost');
    const send = (type: string, body: string | Buffer) =>
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' }).end(body);
    if (version === 0 && pathname === '/') return send('text/html; charset=utf-8', OLD_PAGE);
    if (version === 0 && pathname === '/sw.js') return send('text/javascript', OLD_SW);
    let file = join(dist, pathname);
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) return res.writeHead(404).end();
    const body = readFileSync(file);
    if (pathname === '/sw.js') return send('text/javascript', `${body.toString()}\n// ${version}`);
    return send(TYPES[extname(file)] ?? 'application/octet-stream', body);
  });
  await new Promise<void>((r) => server.listen(0, r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});
test.afterEach(() => {
  server.closeAllConnections();
  server.close();
});

const controlled = (page: Page) =>
  page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise((r) =>
        navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }),
      );
  });
const isWaiting = (page: Page) =>
  page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())?.waiting));
/** 画面に目印を付ける。読み直すと消える。 */
const mark = (page: Page) => page.evaluate(() => void ((window as { mark?: boolean }).mark = true));
const marked = (page: Page) =>
  page.evaluate(() => (window as { mark?: boolean }).mark === true).catch(() => true);
const findUpdate = (page: Page) =>
  page.evaluate(async () => void (await (await navigator.serviceWorker.getRegistration())?.update()));

test('前の版の画面を開いたままの端末は、再読み込みで新しい版になる', async ({ page }) => {
  version = 0;
  await page.goto(`${base}/#/settings`);
  await controlled(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('前の版');
  version = 1;
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('設定', { timeout: 20_000 });
  // 開いていた画面に戻り、印は残らない
  expect(page.url()).toBe(`${base}/#/settings`);
});

test('対局中は切り替えず、ホームに戻ると切り替える', async ({ page }) => {
  await page.goto(`${base}/#/solo/new`);
  await controlled(page);
  await mark(page);
  version = 2;
  await findUpdate(page);
  await expect.poll(() => isWaiting(page), { timeout: 20_000 }).toBe(true);
  await page.waitForTimeout(1_500);
  expect(await marked(page)).toBe(true);
  await page.evaluate(() => (location.hash = '#/'));
  await expect.poll(() => marked(page), { timeout: 20_000 }).toBe(false);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Village Log');
  await expect.poll(() => isWaiting(page)).toBe(false);
});

test('前に取り終わっていた新しい版は、次に開いたときに切り替わる。ほかの画面があれば待つ', async ({
  page,
  context,
}) => {
  await page.goto(`${base}/#/settings`);
  await controlled(page);
  const other = await context.newPage();
  await other.goto(`${base}/#/roles`);
  version = 2;
  await findUpdate(page);
  await expect.poll(() => isWaiting(page), { timeout: 20_000 }).toBe(true);
  await page.reload();
  await page.waitForTimeout(1_500);
  expect(await isWaiting(page)).toBe(true);
  await other.close();
  await page.reload();
  await expect.poll(() => isWaiting(page).catch(() => true), { timeout: 20_000 }).toBe(false);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('設定');
});
