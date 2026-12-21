/**
 * 配信済みの URL に対して画面テストを走らせる（REL-05）。
 *
 *   pnpm e2e:remote [テストのパス] [--project chromium]
 *
 * URL は E2E_BASE_URL（なければ本番 https://village-log.withub.jp）。
 */
import { spawnSync } from 'node:child_process';

const url = process.env.E2E_BASE_URL ?? 'https://village-log.withub.jp';
const args = process.argv.slice(2);
if (!args.some((a) => a.startsWith('--project'))) args.push('--project', 'chromium');
console.info(`画面テストの相手: ${url}`);
const r = spawnSync('pnpm', ['exec', 'playwright', 'test', ...args], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, E2E_BASE_URL: url },
});
process.exit(r.status ?? 1);
