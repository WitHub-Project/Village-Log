import { defineConfig, devices } from '@playwright/test';

/**
 * 画面テスト（BASE-07）。`vite preview` で本番と同じビルドを開いて試す。
 * 既定は3エンジン（Chromium・WebKit・Firefox）とスマートフォン・タブレットの画面サイズ。
 * PR の CI では `--project chromium` だけを回す。
 */
const port = Number(process.env['E2E_PORT'] ?? 4173);
/** 配信済みの URL に対して走らせる（`pnpm e2e:remote`。REL-05）。このときは手元のサーバーを立てない。 */
const remote = process.env['E2E_BASE_URL'];

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env['CI']),
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: remote ?? `http://localhost:${port}`,
    trace: 'retain-on-failure',
    locale: 'ja-JP',
    colorScheme: 'dark',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'mobile-chrome', use: { ...devices['Pixel 7'] } },
    { name: 'mobile-safari', use: { ...devices['iPhone 14'] } },
    { name: 'tablet', use: { ...devices['iPad (gen 7)'] } },
  ],
  ...(remote
    ? {}
    : {
        webServer: {
          command: `pnpm build:e2e && pnpm preview --port ${port} --strictPort`,
          url: `http://localhost:${port}`,
          reuseExistingServer: !process.env['CI'],
          timeout: 120_000,
        },
      }),
});
