/// <reference lib="webworker" />
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { NetworkFirst } from 'workbox-strategies';

/**
 * Service Worker（REL-02。設計 11.3）。アプリ本体（画面とコード）と配信データを事前に保存する。
 * - 事前保存はビルドごとの一覧（版ごとに中身のハッシュで管理。古いものは消す）
 * - 配信データの manifest だけは新しい版を確かめるためネットから先に読む（オフラインなら保存したもの）
 * - 更新は待機させ、すべての画面を閉じた次の起動で切り替える（対局中は切り替えない。skipWaiting しない）
 * - モデルのキャッシュは UX-05 で行う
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

registerRoute(
  ({ url }) => url.origin === self.location.origin && url.pathname === '/content/manifest.json',
  new NetworkFirst({ cacheName: 'content-manifest', networkTimeoutSeconds: 3 }),
);
