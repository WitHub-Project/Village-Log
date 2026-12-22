/**
 * npm から取ってこられない場所で、単体テストを手早く動かす（CPU-17）。
 *
 *   node --import ./scripts/offline/register.mjs scripts/offline/test.mjs                  CPU・自動対戦・再現テスト
 *   node --import ./scripts/offline/register.mjs scripts/offline/test.mjs src/domain/cpu   フォルダかファイルを選ぶ
 *
 * vitest の代わりに小さな写し（vitest.mjs）を使うので、本物の確かめは CI の pnpm verify で行う。
 * 使えない外部パッケージ（fast-check など）を読むテストは飛ばし、飛ばしたと書き出す。
 */
import { spawnSync } from 'node:child_process';
import { globSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
if (args[0] === '--one') {
  const file = args[1] ?? '';
  try {
    await import(pathToFileURL(resolve(file)).href);
    const { run } = await import('./vitest.mjs');
    const { pass, failures } = await run();
    for (const f of failures) console.error(`✗ ${file} > ${f.name}\n    ${f.message}`);
    console.info(`${failures.length ? '失敗' : 'OK  '} ${file} 成功${pass}・失敗${failures.length}`);
    if (failures.length) process.exitCode = 1;
  } catch (e) {
    if (!(e instanceof Error) || !('code' in e) || e.code !== 'ERR_MODULE_NOT_FOUND') throw e;
    console.info(`飛ばす ${file}（${e.message.split('\n')[0]}）`);
  }
} else {
  const targets = args.length ? args : ['src/domain/cpu', 'eval/selfplay', 'tests/replay'];
  const files = targets.flatMap((t) =>
    statSync(t).isDirectory()
      ? globSync(`${t}/**/*.test.ts`).filter((f) => !f.endsWith('.browser.test.ts'))
      : [t],
  );
  let failed = 0;
  for (const file of files.sort()) {
    const r = spawnSync(
      process.execPath,
      ['--no-warnings', ...process.execArgv, import.meta.filename, '--one', file],
      {
        stdio: 'inherit',
      },
    );
    if (r.status !== 0) failed++;
  }
  console.info(`${files.length} ファイル中 ${failed} ファイルが失敗`);
  if (failed) process.exitCode = 1;
}
