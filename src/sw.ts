/// <reference lib="webworker" />
import { ExpirationPlugin } from 'workbox-expiration';
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst } from 'workbox-strategies';

/**
 * Service Worker（REL-02。設計 11.3）。アプリ本体（画面とコード）と配信データを事前に保存する。
 * - 事前保存はビルドごとの一覧（版ごとに中身のハッシュで管理。古いものは消す）
 * - 配信データの manifest だけは新しい版を確かめるためネットから先に読む（オフラインなら保存したもの）
 * - 更新は待機させ、すべての画面を閉じた次の起動で切り替える（対局中は切り替えない。skipWaiting しない）
 * - 音声認識の実行環境（wasm。約15MB）は事前には保存せず、初めて使ったときに保存する
 * - モデルは speech Worker と voice Worker が Cache Storage に置く（src/workers/model-store.ts。ここでは扱わない）
 */
declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: (string | { url: string; revision: string | null })[];
};

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

// 初めて入ったときは、開いている画面をすぐ受け持つ（すぐオフラインでも使える）。
// 更新のときは待機したままなので、ここに来るのは次の起動で切り替わったとき（対局中は切り替えない）
self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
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
