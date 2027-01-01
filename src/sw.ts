/// <reference lib="webworker" />
import { ExpirationPlugin } from 'workbox-expiration';
import { cleanupOutdatedCaches, PrecacheController, PrecacheRoute } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst } from 'workbox-strategies';
import { ASK_UPDATES, SWITCH_NOW, UPDATED_PARAM } from './app/shared/pwa-messages';

/**
 * Service Worker（REL-02。設計 11.3）。アプリ本体（画面とコード）と配信データを事前に保存する。
 * - 事前保存はビルドごとの一覧（版ごとに中身のハッシュで管理。古いものは消す）
 * - 配信データの manifest だけは新しい版を確かめるためネットから先に読む（オフラインなら保存したもの）
 * - 更新は待機させ、画面を開いた直後かホームにいるときに切り替える（UX-33。app/shared/pwa.ts。対局中は切り替えない）
 * - 音声認識の実行環境（wasm。約15MB）は事前には保存せず、初めて使ったときに保存する
 * - モデルは speech Worker と voice Worker が Cache Storage に置く（src/workers/model-store.ts。ここでは扱わない）
 */
declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: (string | { url: string; revision: string | null })[];
};

const precache = new PrecacheController();
precache.addToCacheList(self.__WB_MANIFEST);
registerRoute(
  new PrecacheRoute(precache, { ignoreURLParametersMatching: [new RegExp(`^${UPDATED_PARAM}$`)] }),
);
cleanupOutdatedCaches();

/** 開いてからこの時間のうちに取り終わったら、開いた直後とみなす。 */
const JUST_OPENED_MS = 20_000;
/** 画面が答えるのを待つ長さ。 */
const ANSWER_MS = 1_000;
/** 前の版の画面があり、切り替わったら開き直す。 */
let oldPage = false;

const openPages = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });

/** 更新の切り替えを自分でする画面か。UX-33 より前の版の画面は答えない。 */
function handlesUpdates(page: Client): Promise<boolean> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => resolve(true);
    setTimeout(() => resolve(false), ANSWER_MS);
    page.postMessage(ASK_UPDATES, [port2]);
  });
}

self.addEventListener('install', (event) => {
  const startedAt = Date.now();
  const run = async () => {
    await precache.install(event);
    // 更新を確かめるのは画面を開いたとき。UX-33 より前の版の画面は自分では切り替わらず、もう配っていないモデルを
    // 取りに行って失敗する。開いた直後なら、ここで切り替える
    if (!self.registration.active || Date.now() - startedAt > JUST_OPENED_MS) return;
    const [page, ...others] = await openPages();
    if (!page || others.length > 0 || (await handlesUpdates(page))) return;
    oldPage = true;
    void self.skipWaiting();
  };
  event.waitUntil(run());
});

// 画面から「いま切り替えてよい」と言われた。ほかの画面が対局中かもしれないので、1つだけのときに切り替える
self.addEventListener('message', (event) => {
  if (event.data !== SWITCH_NOW) return;
  event.waitUntil(openPages().then((pages) => (pages.length === 1 ? self.skipWaiting() : undefined)));
});

// 初めて入ったときは、開いている画面をすぐ受け持つ（すぐオフラインでも使える）
self.addEventListener('activate', (event) => {
  const run = async () => {
    await precache.activate(event);
    await self.clients.claim();
    if (!oldPage) return;
    for (const page of await self.clients.matchAll({ type: 'window' })) {
      // # の付いた同じアドレスへ移っても読み直さないので、印を付ける（app/shared/pwa.ts が消す）
      const url = new URL(page.url);
      url.searchParams.set(UPDATED_PARAM, '1');
      // 読み直しは切り替えが終わるのを待つので、ここでは待たない
      void page.navigate(url.href).catch(() => undefined);
    }
  };
  event.waitUntil(run());
});

// CPU の声の実行環境（1つ約0.2MB。使うのは声と読みの2つ。UX-25）。下の約15MBのものを追い出さないように分ける
registerRoute(
  ({ url }) =>
    url.origin === self.location.origin && /^\/assets\/chibi_(tts|yomi).+\.wasm$/.test(url.pathname),
  new CacheFirst({ cacheName: 'wasm-voice', plugins: [new ExpirationPlugin({ maxEntries: 2 }) as object] }),
);

// 文字起こしの実行環境（chibi-asr-v2。REAL-13）。下の発話区間の検出のものと消し合わないように分ける
registerRoute(
  ({ url }) => url.origin === self.location.origin && /^\/assets\/chibi_asr.+\.wasm$/.test(url.pathname),
  new CacheFirst({ cacheName: 'wasm-asr', plugins: [new ExpirationPlugin({ maxEntries: 1 }) as object] }),
);

// 名前に中身のハッシュが入るので、保存したものをそのまま使ってよい。古い版は消す
registerRoute(
  ({ url }) => url.origin === self.location.origin && /^\/assets\/.+\.wasm$/.test(url.pathname),
  new CacheFirst({ cacheName: 'wasm', plugins: [new ExpirationPlugin({ maxEntries: 1 }) as object] }),
);

registerRoute(
  ({ url }) => url.origin === self.location.origin && url.pathname === '/content/manifest.json',
  new NetworkFirst({ cacheName: 'content-manifest', networkTimeoutSeconds: 3 }),
);
