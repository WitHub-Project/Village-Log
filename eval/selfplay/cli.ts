/**
 * 自動対戦（CPU-15・CPU-17）。
 *
 *   pnpm selfplay --games 100                                   9人村・中級で100戦
 *   pnpm selfplay --games 1000 --preset all --difficulty all    全部の組（8構成×3難易度）で1,000戦ずつ
 *   pnpm selfplay --games 1000 --preset 9,12 --versus           村と人狼の難易度を変えて強さを比べる
 *
 * --seed は最初のシード（既定1）。nightly なら日本時間の日付から決める（毎晩ちがう対戦になり、記録したシードで再現できる）。
 * --rounds は1日の議論のラウンド数（既定はアプリと同じ5）。--jobs は同時に動かすプロセスの数（既定は CPU の数）。
 * --compare <ファイル> は、前の結果の JSON との差を付けて表にする。
 * 破綻が1件でもあれば失敗する。--assert は村人陣営の勝率35〜65%も確かめる（9人村と12人村。CPU-16）。
 * 結果は --out（既定は eval/reports/selfplay-<日時>.json）に書く。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, resolve } from 'node:path';
import { DIFFICULTIES, type Difficulty } from '../../src/domain/content';
import { compareTable, type Report } from './compare';
import { runPool, serve, type Combo } from './pool';
import { SELFPLAY_PRESETS } from './presets';
import { ASSERTED_PRESETS, DEFAULT_ROUNDS, nightlySeed, totalBreakdowns, WIN_RATE_RANGE } from './selfplay';

async function main() {
  const args = process.argv.slice(2);
  const value = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const started = new Date();
  const games = Number(value('--games') ?? 100);
  const presetArg = value('--preset') ?? '9';
  const presets =
    presetArg === 'all' ? Object.keys(SELFPLAY_PRESETS).map(Number) : presetArg.split(',').map(Number);
  const diffArg = value('--difficulty') ?? 'normal';
  const difficulties = (diffArg === 'all' ? [...DIFFICULTIES] : diffArg.split(',')) as Difficulty[];
  const seedArg = value('--seed') ?? '1';
  const seed = seedArg === 'nightly' ? nightlySeed(started) : Number(seedArg);
  const rounds = Number(value('--rounds') ?? DEFAULT_ROUNDS);
  const jobs = Number(value('--jobs') ?? availableParallelism());
  const versus = args.includes('--versus');
  for (const p of presets) if (!SELFPLAY_PRESETS[p]) throw new Error(`プリセットがない: ${p}人村`);

  const combos: Combo[] = presets.flatMap((preset) =>
    versus
      ? DIFFICULTIES.flatMap((difficulty) => DIFFICULTIES.map((wolves) => ({ preset, difficulty, wolves })))
      : difficulties.map((difficulty) => ({ preset, difficulty })),
  );
  const summaries = await runPool({ combos, games, seed, rounds, jobs });
  const seconds = Math.round((Date.now() - started.getTime()) / 1000);

  const compareWith = value('--compare');
  const previous = compareWith
    ? (JSON.parse(readFileSync(resolve(compareWith), 'utf8')) as Report).summaries
    : [];
  console.info(compareTable(previous, summaries));
  console.info(
    `\nシード ${seed}〜${seed + games - 1}・${rounds}ラウンド・${jobs}プロセスで ${seconds} 秒（合計 ${summaries.reduce((n, s) => n + s.games, 0)} 戦）`,
  );
  for (const s of summaries)
    for (const e of s.examples)
      console.error(`破綻 ${s.preset}/${s.difficulty} seed ${e.seed}: ${e.kind} ${e.message}`);

  const stamp = started.toISOString().replace(/[:.]/g, '-');
  const out = resolve(value('--out') ?? resolve(import.meta.dirname, `../reports/selfplay-${stamp}.json`));
  mkdirSync(dirname(out), { recursive: true });
  const report: Report = {
    startedAt: started.toISOString(),
    config: { games, presets, difficulties, seed, rounds, versus },
    seconds,
    summaries,
  };
  writeFileSync(out, JSON.stringify(report, null, 1) + '\n');
  console.info(`結果: ${out}`);

  let failed = summaries.some((s) => totalBreakdowns(s) > 0);
  if (args.includes('--assert') && !versus)
    for (const s of summaries)
      if (
        ASSERTED_PRESETS.includes(s.preset) &&
        (s.villageWinRate < WIN_RATE_RANGE[0] || s.villageWinRate > WIN_RATE_RANGE[1])
      ) {
        console.error(`勝率が範囲外: ${s.preset}/${s.difficulty} ${(s.villageWinRate * 100).toFixed(1)}%`);
        failed = true;
      }
  if (failed) process.exitCode = 1;
}

if (process.argv.includes('--worker')) serve();
else await main();
