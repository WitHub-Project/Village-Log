/**
 * 自動対戦を CPU の数だけのプロセスに分けて回す（CPU-17）。
 * 同じ起動のしかた（tsx かオフラインの読み込み）を子に引き継ぐため、fork で自分自身を立ち上げる。
 * 1戦ごとの結果はシードだけで決まるので、分け方を変えても集計は同じになる。
 */
import { fork } from 'node:child_process';
import type { Difficulty } from '../../src/domain/content';
import { SELFPLAY_PRESETS } from './presets';
import { playGame, summarize, type ComboSummary, type GameResult } from './selfplay';

export interface Combo {
  readonly preset: number;
  readonly difficulty: Difficulty;
  /** 人狼陣営だけの難易度（強さの比べ）。 */
  readonly wolves?: Difficulty;
}

interface Job extends Combo {
  readonly combo: number;
  readonly from: number;
  readonly count: number;
  readonly rounds: number;
}

/** 1つの仕事で回す対戦の数。 */
const CHUNK = 50;

function play(job: Job): GameResult[] {
  const regulation = SELFPLAY_PRESETS[job.preset];
  if (!regulation) throw new Error(`プリセットがない: ${job.preset}人村`);
  return Array.from({ length: job.count }, (_, i) =>
    playGame(regulation, job.difficulty, job.from + i, job.rounds, job.wolves),
  );
}

/** 子のプロセス: 仕事を受けて結果を返す。 */
export function serve(): void {
  process.on('message', (job: Job) => process.send!({ job, results: play(job) }));
  process.send!({ ready: true });
}

export async function runPool(config: {
  readonly combos: readonly Combo[];
  readonly games: number;
  readonly seed: number;
  readonly rounds: number;
  readonly jobs: number;
}): Promise<ComboSummary[]> {
  // 重い組（人数の多い村）から配る
  const chunks = Array.from({ length: Math.ceil(config.games / CHUNK) }, (_, k) => k);
  const queue: Job[] = config.combos
    .flatMap((c, combo) =>
      chunks.map((k) => ({
        ...c,
        combo,
        from: config.seed + k * CHUNK,
        count: Math.min(CHUNK, config.games - k * CHUNK),
        rounds: config.rounds,
      })),
    )
    .sort((a, b) => b.preset - a.preset);
  const done: GameResult[][] = config.combos.map(() => []);
  const workers = Math.min(config.jobs, queue.length);
  /** 1つのプロセスを立ち上げ、仕事がなくなるまで渡し続ける。 */
  const runWorker = () =>
    new Promise<void>((ok, fail) => {
      const child = fork(process.argv[1]!, ['--worker'], { execArgv: process.execArgv });
      let finished = false;
      child.on('message', (m: { job?: Job; results?: GameResult[] }) => {
        if (m.job && m.results) done[m.job.combo]!.push(...m.results);
        const next = queue.shift();
        if (next) child.send(next);
        else {
          finished = true;
          child.kill();
        }
      });
      child.on('error', fail);
      // 途中で止められた（メモリ不足など）ときは、足りない結果を集計せずに失敗にする
      child.on('exit', (code, signal) =>
        finished ? ok() : fail(new Error(`自動対戦のプロセスが途中で止まった（${signal ?? code}）`)),
      );
    });
  if (workers <= 1) for (const job of queue) done[job.combo]!.push(...play(job));
  else await Promise.all(Array.from({ length: workers }, runWorker));
  return config.combos.map((c, i) =>
    summarize(
      SELFPLAY_PRESETS[c.preset]!.name,
      c.difficulty,
      done[i]!.sort((a, b) => a.seed - b.seed),
      c.wolves,
    ),
  );
}
