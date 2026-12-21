import { playwright } from '@vitest/browser-playwright';
import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';

/**
 * 単体テストは2つのプロジェクトに分ける（BASE-06）。
 * - unit: Node で動かす（domain・app の純粋な部分・scripts・契約テスト・再現性テスト）
 * - browser: 実ブラウザで動かす（IndexedDB・CryptoKey の保存・Worker）。ファイル名は *.browser.test.ts
 */
const browserEngines = (process.env['VITEST_BROWSERS'] ?? 'chromium,webkit,firefox')
  .split(',')
  .map((s) => s.trim())
  .filter((s): s is 'chromium' | 'webkit' | 'firefox' => ['chromium', 'webkit', 'firefox'].includes(s));

export default defineConfig((env) =>
  mergeConfig(
    viteConfig(env),
    defineConfig({
      test: {
        coverage: {
          provider: 'v8',
          include: ['src/**/*.{ts,tsx}'],
          exclude: [
            'src/**/*.test.{ts,tsx}',
            'src/**/*.bench.ts',
            'src/**/README.md',
            'src/main.tsx',
            'src/sw.ts',
          ],
          reporter: ['text-summary', 'html', 'json-summary'],
          thresholds: { 'src/domain/**': { lines: 90 } },
        },
        projects: [
          {
            extends: true,
            test: {
              name: 'unit',
              environment: 'node',
              include: [
                'src/**/*.test.{ts,tsx}',
                'scripts/**/*.test.ts',
                'worker/**/*.test.ts',
                'eval/**/*.test.ts',
                'tests/contract/**/*.test.ts',
                'tests/replay/**/*.test.ts',
              ],
              exclude: ['src/**/*.browser.test.{ts,tsx}', 'node_modules/**'],
            },
          },
          {
            extends: true,
            test: {
              name: 'browser',
              include: ['src/**/*.browser.test.{ts,tsx}'],
              browser: {
                enabled: true,
                headless: true,
                provider: playwright(),
                instances: browserEngines.map((browser) => ({ browser })),
              },
            },
          },
        ],
      },
    }),
  ),
);
