import { fileURLToPath } from 'node:url';
import preact from '@preact/preset-vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vite';

const src = (dir: string): string => fileURLToPath(new URL(`./src/${dir}`, import.meta.url));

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
  plugins: [preact(), ...(mode === 'https' ? [basicSsl({ name: 'village-log-dev' })] : [])],
  resolve: { alias: aliases },
  worker: { format: 'es' as const },
  build: { target: 'es2023', sourcemap: true },
}));
