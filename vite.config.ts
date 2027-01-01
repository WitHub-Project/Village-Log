import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import preact from '@preact/preset-vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { contentPlugin } from './scripts/vite/content-plugin.ts';
import { modelsFetched, modelsPlugin } from './scripts/vite/models-plugin.ts';
import { ortMemoryCap } from './scripts/vite/ort-memory-cap.ts';
import { pagesHeadersPlugin, previewHeadersPlugin, securityHeaders } from './scripts/vite/headers.ts';
import { staticPagesPlugin } from './scripts/vite/static-pages.ts';
import { workerChunks, workerEntryCheck } from './scripts/vite/worker-entry.ts';
import { witcoreVersion } from './scripts/vite/witcore-version.ts';

const src = (dir: string): string => fileURLToPath(new URL(`./src/${dir}`, import.meta.url));
const root = (file: string): string => fileURLToPath(new URL(`./${file}`, import.meta.url));

/** 診断ページ（本番のビルドには含めない。`--mode e2e` と開発サーバーで使う）。 */
const diagnostics = {
  workerPing: root('diagnostics/worker-ping.html'),
  cpuWorker: root('diagnostics/cpu-worker.html'),
  brainWorker: root('diagnostics/brain-worker.html'),
  speechWorker: root('diagnostics/speech-worker.html'),
  seatmap: root('diagnostics/seatmap.html'),
  realPipeline: root('diagnostics/real-pipeline.html'),
  bench: root('bench.html'),
  components: root('components.html'),
};

/** 層ごとの別名（tsconfig.json の paths と同じ）。 */
export const aliases = {
  '@domain': src('domain'),
  '@app': src('app'),
  '@storage': src('storage'),
  '@workers': src('workers'),
  '@ui': src('ui'),
};

/** アプリの版（package.json。設定の画面に出す。UI-10） */
process.env['VITE_APP_VERSION'] ??= (
  JSON.parse(readFileSync(root('package.json'), 'utf8')) as { version: string }
).version;

/** 共通ライブラリ witcore の版（ゲームの記録と設定の画面に残す） */
process.env['VITE_WITCORE_VERSION'] ??= witcoreVersion();

export default defineConfig(({ mode, command, isPreview }) => {
  // 音声認識のモデルを一緒に配るか（ADR 0018）。本番は scripts/models/stage.ts が渡す。
  // 開発サーバーは、モデルを取ってあれば（pnpm models:fetch）使う。どちらでもなければ音声入力は使えない
  if (command === 'serve' && !isPreview && mode !== 'test' && modelsFetched())
    process.env['VITE_SPEECH_MODELS'] ??= '1';
  return {
    // `pnpm dev:https`（--mode https）のときだけ自己署名の証明書で HTTPS にする（BASE-09）。
    plugins: [
      preact(),
      ortMemoryCap(),
      modelsPlugin(),
      contentPlugin(root('content')),
      // 本番の配信先（Cloudflare Pages）のヘッダー（REL-01）。preview と同じものを dist/_headers に書く
      pagesHeadersPlugin(),
      previewHeadersPlugin(),
      // 検索と AI に見せる、本文入りのページと sitemap.xml（UX-24。ADR 0036）
      staticPagesPlugin(),
      ...(mode === 'https' ? [basicSsl({ name: 'village-log-dev' })] : []),
      // PWA（REL-02。設計 11.3）。Service Worker は src/sw.ts（injectManifest）。登録は main.tsx が本番だけで行う
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        injectRegister: false,
        registerType: 'prompt',
        manifest: {
          name: 'Village Log',
          short_name: 'Village Log',
          description: '人狼ゲームのソロプレイと、リアルの人狼の支援・攻略',
          lang: 'ja',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          orientation: 'portrait',
          background_color: '#0a0b12',
          theme_color: '#0a0b12',
          icons: [
            { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        injectManifest: {
          globPatterns: ['**/*.{js,css,html,webp,png,svg,json,woff2}'],
          // 共有の画像は、アプリの中では使わない
          globIgnores: ['**/node_modules/**/*', 'brand/og.png'],
          maximumFileSizeToCacheInBytes: 2 * 1024 * 1024,
        },
        devOptions: { enabled: false },
      }),
    ],
    resolve: { alias: aliases },
    // 本番と同じ配信ヘッダー（TV-03）。開発サーバーは Vite の差し込むスクリプトがあるので CSP を付けない
    preview: { headers: securityHeaders() },
    server: { headers: securityHeaders({ csp: false }) },
    worker: {
      format: 'es' as const,
      plugins: () => [ortMemoryCap(), workerEntryCheck()],
      rolldownOptions: { output: workerChunks },
    },
    // wasm を import.meta.url から読むので、開発サーバーでまとめさせない
    optimizeDeps: { exclude: ['onnxruntime-web'] },
    build: {
      target: 'es2023',
      sourcemap: true,
      rolldownOptions: {
        input: { main: root('index.html'), ...(mode === 'e2e' ? diagnostics : {}) },
      },
    },
  };
});
