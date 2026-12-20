/**
 * 自動対戦の結果を前回と比べ、Markdown の表を出す（OPS-02。毎夜の実行のまとめに書く）。
 *
 *   tsx eval/selfplay/compare.ts <前回のフォルダ> <今回のフォルダ>
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { ComboSummary } from './selfplay';

export interface Report {
  readonly summaries: readonly ComboSummary[];
}

export function readReports(dir: string): ComboSummary[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => (JSON.parse(readFileSync(join(dir, f), 'utf8')) as Report).summaries);
}

const key = (s: ComboSummary) => `${s.preset}/${s.difficulty}`;
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const signed = (x: number) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}`;

export function compareTable(previous: readonly ComboSummary[], current: readonly ComboSummary[]): string {
  const before = new Map(previous.map((s) => [key(s), s]));
  const rows = [...current]
    .sort((a, b) => (key(a) < key(b) ? -1 : 1))
    .map((s) => {
      const p = before.get(key(s));
      const breakdowns = s.breakdowns.stall + s.breakdowns.exception + s.breakdowns.lineFailure;
      return `| ${s.preset} | ${s.difficulty} | ${s.games} | ${pct(s.villageWinRate)} | ${p ? signed(s.villageWinRate - p.villageWinRate) : '—'} | ${breakdowns} | ${pct(s.wolvesInTopRate)} | ${p ? signed(s.wolvesInTopRate - p.wolvesInTopRate) : '—'} | ${s.averageMs.toFixed(1)} |`;
    });
  return [
    '## 毎夜の自動対戦',
    '',
    '| プリセット | 難易度 | 対戦 | 村勝率 | 前回との差 | 破綻 | 上位に人狼 | 前回との差 | 1戦ms |',
    '|---|---|---|---|---|---|---|---|---|',
    ...rows,
    '',
    previous.length ? '' : '前回の結果はない（初回）。',
  ].join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const [prev = 'previous', cur = 'current'] = process.argv.slice(2);
  console.info(compareTable(readReports(prev), readReports(cur)));
}
