/**
 * 配信データを作る（CNT-02）。
 *
 *   pnpm content:build            content-src/ から content/*.json と manifest.json を作る
 *   pnpm content:check            作り直して、書いてあるものと違わないことを確かめる（CI）
 *   pnpm content:check --release  さらに draft と未監修の行がないことを確かめる
 */
import { resolve } from 'node:path';
import { CONVERTERS } from './converters';
import { buildAll, diffAll, releaseBlockers, writeAll } from './pipeline';

const args = new Set(process.argv.slice(2));
const root = resolve(import.meta.dirname, '../..');
const outDir = resolve(root, 'content');

const built = await buildAll(root, CONVERTERS);
for (const f of built.files) {
  const summary = Object.entries(f.output.summary ?? {})
    .map(([k, n]) => `${k} ${n}`)
    .join('・');
  const review = f.output.review ? `（未監修 ${f.output.review.unreviewed}/${f.output.review.total}）` : '';
  console.info(`${f.entry.path}: ${summary}${review}${f.entry.draft ? ' [draft]' : ''}`);
}

if (args.has('--check')) {
  const problems = diffAll(outDir, built);
  if (args.has('--release')) problems.push(...releaseBlockers(built.files));
  if (problems.length) {
    console.error(problems.map((p) => `✗ ${p}`).join('\n'));
    process.exit(1);
  }
  console.info(`配信データは最新（${built.files.length} ファイル）`);
} else {
  writeAll(outDir, built);
  console.info(`content/ に ${built.files.length} ファイルと manifest.json を書いた`);
}
