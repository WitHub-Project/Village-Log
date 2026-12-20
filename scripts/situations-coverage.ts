/**
 * 状況判定の網羅（CPU-04）。カテゴリごとに、判定が登録されていないセットの数を出す。
 *
 *   pnpm situations:coverage                         一覧を出す
 *   pnpm situations:coverage --category 疑い,庇い    カテゴリを絞る（日本語の名前）
 *   pnpm situations:coverage --assert                未登録が1件でもあれば失敗（--strict も同じ）
 *   pnpm situations:coverage --advice [--series C,W] アドバイスの状況（67。ADV-02）
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { codeOf, jaOf, type CpuLinesContent } from '../src/domain/content';
import { adviceSituationCoverage, ADVICE_SERIES, type AdviceSeries } from '../src/domain/advice/situations';
import type { AdvicesContent } from '../src/domain/content';
import { situationCoverage } from '../src/domain/cpu/situations';

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const value = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

if (flag('--advice')) {
  const advices = JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../content/advices.v1.json'), 'utf8'),
  ) as AdvicesContent;
  const series = value('--series')
    ?.split(',')
    .map((x) => {
      const s = x.trim().toUpperCase();
      if (!(ADVICE_SERIES as readonly string[]).includes(s)) throw new Error(`知らない系統: ${x}`);
      return s as AdviceSeries;
    });
  const rows = adviceSituationCoverage(advices.situations).filter(
    (r) => !series || series.includes(r.series),
  );
  console.table(
    Object.fromEntries(
      rows.map((r) => [r.series, { 状況: r.total, 登録済み: r.registered, 未登録: r.unregistered.length }]),
    ),
  );
  const missing = rows.flatMap((r) => r.unregistered);
  const total = rows.reduce((n, r) => n + r.total, 0);
  console.info(
    `未登録 ${missing.length} / ${total} 状況${missing.length ? `（${missing.join('・')}）` : ''}`,
  );
  process.exit((flag('--assert') || flag('--strict')) && missing.length > 0 ? 1 : 0);
}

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
