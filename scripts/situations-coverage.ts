/**
 * 状況判定の網羅（CPU-04）。カテゴリごとに、判定が登録されていないセットの数を出す。
 *
 *   pnpm situations:coverage                         一覧を出す
 *   pnpm situations:coverage --category 疑い,庇い    カテゴリを絞る（日本語の名前）
 *   pnpm situations:coverage --assert                未登録が1件でもあれば失敗（--strict も同じ）
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { codeOf, jaOf, type CpuLinesContent } from '../src/domain/content';
import { situationCoverage } from '../src/domain/cpu/situations';

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const value = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const content = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../content/cpu-lines.v2.json'), 'utf8'),
) as CpuLinesContent;
const only = value('--category')
  ?.split(',')
  .map((ja) => {
    const code = codeOf('cpuLineCategory', ja.trim());
    if (!code) throw new Error(`知らないカテゴリ: ${ja}`);
    return code;
  });
const rows = situationCoverage(content.sets).filter((r) => !only || only.includes(r.category));
console.table(
  Object.fromEntries(
    rows.map((r) => [
      jaOf('cpuLineCategory', r.category),
      { セット: r.total, 登録済み: r.registered, 未登録: r.unregistered.length },
    ]),
  ),
);
const missing = rows.flatMap((r) => r.unregistered);
const total = rows.reduce((n, r) => n + r.total, 0);
console.info(
  `未登録 ${missing.length} / ${total} セット${missing.length ? `（${missing.slice(0, 20).join('・')}${missing.length > 20 ? '…' : ''}）` : ''}`,
);
if ((flag('--assert') || flag('--strict')) && missing.length > 0) process.exit(1);
