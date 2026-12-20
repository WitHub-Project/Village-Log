/**
 * 自動対戦（CPU-15）。
 *
 *   pnpm selfplay --games 100                         9人村・中級で100戦
 *   pnpm selfplay --games 1000 --preset 9,12 --difficulty all --assert
 *
 * 破綻が1件でもあれば失敗する。--assert は村人陣営の勝率35〜65%も確かめる（CPU-16）。
 * 結果は eval/reports/selfplay-<日時>.json に書く。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DIFFICULTIES, type Difficulty } from '../../src/domain/content';
import { SELFPLAY_PRESETS } from './presets';
import { runSelfplay, totalBreakdowns, WIN_RATE_RANGE } from './selfplay';

const args = process.argv.slice(2);
const value = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const games = Number(value('--games') ?? 100);
const presets = (value('--preset') ?? '9').split(',').map(Number);
const diffArg = value('--difficulty') ?? 'normal';
const difficulties = (diffArg === 'all' ? [...DIFFICULTIES] : diffArg.split(',')) as Difficulty[];
const seed = Number(value('--seed') ?? 1);
const assert = args.includes('--assert');

const started = new Date();
const summaries = runSelfplay({ games, presets, difficulties, seed, presetTable: SELFPLAY_PRESETS });
console.table(
  summaries.map((s) => ({
    プリセット: s.preset,
    難易度: s.difficulty,
    対戦: s.games,
    村勝率: `${(s.villageWinRate * 100).toFixed(1)}%`,
    破綻: totalBreakdowns(s),
    上位に人狼: `${(s.wolvesInTopRate * 100).toFixed(1)}%`,
    平均日数: s.averageDays.toFixed(2),
    '1戦ms': s.averageMs.toFixed(1),
  })),
);
for (const s of summaries)
  for (const e of s.examples)
    console.error(`破綻 ${s.preset}/${s.difficulty} seed ${e.seed}: ${e.kind} ${e.message}`);

const dir = resolve(import.meta.dirname, '../reports');
mkdirSync(dir, { recursive: true });
const stamp = started.toISOString().replace(/[:.]/g, '-');
const out = resolve(dir, `selfplay-${stamp}.json`);
writeFileSync(
  out,
  JSON.stringify(
    { startedAt: started.toISOString(), config: { games, presets, difficulties, seed }, summaries },
    null,
    2,
  ) + '\n',
);
console.info(`結果: ${out}`);

let failed = summaries.some((s) => totalBreakdowns(s) > 0);
if (assert)
  for (const s of summaries)
    if (s.villageWinRate < WIN_RATE_RANGE[0] || s.villageWinRate > WIN_RATE_RANGE[1]) {
      console.error(`勝率が範囲外: ${s.preset}/${s.difficulty} ${(s.villageWinRate * 100).toFixed(1)}%`);
      failed = true;
    }
if (failed) process.exit(1);
