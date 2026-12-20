/**
 * 状況判定の網羅（CPU-04）。カテゴリごとに、判定が登録されていないセットの数を出す。
 *
 *   pnpm situations:coverage           一覧を出す
 *   pnpm situations:coverage --strict  未登録が1件でもあれば失敗（CPU-16 から CI で使う）
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CpuLinesContent } from '../src/domain/content';
import { jaOf } from '../src/domain/content';
import { situationCoverage } from '../src/domain/cpu/situations';

const content = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../content/cpu-lines.v2.json'), 'utf8'),
) as CpuLinesContent;
const rows = situationCoverage(content.sets);
console.table(
  Object.fromEntries(
    rows.map((r) => [
      jaOf('cpuLineCategory', r.category),
      { セット: r.total, 登録済み: r.registered, 未登録: r.unregistered.length },
    ]),
  ),
);
const missing = rows.reduce((n, r) => n + r.unregistered.length, 0);
console.info(`未登録 ${missing} / ${content.sets.length} セット`);
if (process.argv.includes('--strict') && missing > 0) process.exit(1);
