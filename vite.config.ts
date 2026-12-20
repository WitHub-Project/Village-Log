import { fileURLToPath } from 'node:url';
import preact from '@preact/preset-vite';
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

export default defineConfig({
  plugins: [preact()],
  resolve: { alias: aliases },
  worker: { format: 'es' },
  build: { target: 'es2023', sourcemap: true },
});
