import { fileURLToPath } from 'node:url';
import preact from '@preact/preset-vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vite';
import { contentPlugin } from './scripts/vite/content-plugin.ts';

const src = (dir: string): string => fileURLToPath(new URL(`./src/${dir}`, import.meta.url));
const root = (file: string): string => fileURLToPath(new URL(`./${file}`, import.meta.url));

/** 診断ページ（本番のビルドには含めない。`--mode e2e` と開発サーバーで使う）。 */
const diagnostics = {
  workerPing: root('diagnostics/worker-ping.html'),
  cpuWorker: root('diagnostics/cpu-worker.html'),
  brainWorker: root('diagnostics/brain-worker.html'),
};

/** 層ごとの別名（tsconfig.json の paths と同じ）。 */
export const aliases = {
  '@domain': src('domain'),
  '@app': src('app'),
  '@storage': src('storage'),
  '@workers': src('workers'),
  '@ui': src('ui'),
};

export default defineConfig(({ mode }) => ({
  // `pnpm dev:https`（--mode https）のときだけ自己署名の証明書で HTTPS にする（BASE-09）。
  plugins: [
    preact(),
    contentPlugin(root('content')),
    ...(mode === 'https' ? [basicSsl({ name: 'village-log-dev' })] : []),
  ],
  resolve: { alias: aliases },
  worker: { format: 'es' as const },
  build: {
    target: 'es2023',
    sourcemap: true,
    rolldownOptions: {
      input: { main: root('index.html'), ...(mode === 'e2e' ? diagnostics : {}) },
    },
  },
}));
