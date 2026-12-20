/**
 * 発言の抽出の評価（EVAL-01）。
 *
 *   pnpm eval:extraction --dataset sample     eval/datasets/sample.extraction.jsonl を採点する
 *
 * 分類の正解率・対象の正解率・事実の適合率と再現率・CER を出し、eval/reports/ に結果を書く（コミットしない）。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { evaluateRow, readExtractionSet, score } from './extraction';

const args = process.argv.slice(2);
const i = args.indexOf('--dataset');
const name = i >= 0 ? args[i + 1] : 'sample';
if (!name || !/^[a-z0-9-]+$/.test(name)) throw new Error(`評価セットの名前が正しくない: ${name}`);
const root = resolve(import.meta.dirname, '../..');
const rows = readExtractionSet(resolve(root, `eval/datasets/${name}.extraction.jsonl`));
const results = await Promise.all(rows.map((r) => evaluateRow(r)));
const s = score(results);
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
console.info(`評価セット ${name}: ${s.rows} 件`);
console.table({
  分類の正解率: pct(s.categoryAccuracy),
  対象の正解率: pct(s.targetAccuracy),
  事実の適合率: pct(s.factPrecision),
  事実の再現率: pct(s.factRecall),
  事実のF1: pct(s.factF1),
  CER: s.meanCer === undefined ? '—' : pct(s.meanCer),
});
if (Object.keys(s.confusions).length) console.table(s.confusions);
const misses = results.filter(
  (r) => r.category.expected !== r.category.got || r.facts.expected.join() !== r.facts.got.join(),
);
for (const m of misses.slice(0, 10))
  console.info(
    `× ${m.id}: ${m.category.expected}→${m.category.got} 事実 [${m.facts.expected.join(' / ')}] → [${m.facts.got.join(' / ')}]`,
  );
const dir = resolve(root, 'eval/reports');
mkdirSync(dir, { recursive: true });
const out = resolve(dir, `extraction-${name}.json`);
writeFileSync(out, JSON.stringify({ dataset: name, score: s, results }, null, 2) + '\n');
console.info(`結果: ${out}`);
