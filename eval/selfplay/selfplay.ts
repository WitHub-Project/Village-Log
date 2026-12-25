/**
 * 自動対戦の仕組み（CPU-15。設計 12.1・仕様 11.1）。全員を CPU にして N 戦し、
 * 村人陣営の勝率・破綻（進行が止まる・不正な行動・例外・必ず話すはずの文がない）・各日の人狼度の上位に人狼が入る割合・平均日数を出す。
 */
import { performance } from 'node:perf_hooks';
import characters from '../../content/characters.v1.json';
import cpuLines from '../../content/cpu-lines.v2.json';
import { createRng } from '../../src/app/shared/rng';
import { alivePlayers, type Board } from '../../src/domain/board/board';
import type { CharactersContent, CpuLinesContent, Difficulty } from '../../src/domain/content';
import { createCpuBrain, type CpuProfile } from '../../src/domain/cpu/brain';
import type { CpuUtterance } from '../../src/domain/cpu/talk';
import { apply, awaiting, boardOf, startSolo, type SoloState } from '../../src/domain/gm/engine';
import { weighInference } from '../../src/domain/inference/weights';
import { firstPlayers } from '../../src/domain/test-support/builders';
import {
  SPEC_FEATURE_MULTIPLIERS,
  SPEC_HIDDEN_ROLE_WEIGHTS,
  specPersonality,
} from '../../src/domain/test-support/rules';
import {
  EMPTY_KNOWLEDGE,
  PERSONALITIES,
  type Fact,
  type PlayerId,
  type Regulation,
} from '../../src/domain/types';
import { addCounts, createCollector, type Counts } from './metrics';

export const STEP_LIMIT = 5000;
/** 議論のラウンド数（アプリの初期値と同じ。src/app/solo/setup.ts）。 */
export const DEFAULT_ROUNDS = 5;
const SETS = (cpuLines as CpuLinesContent).sets;
const VIEW = { features: SPEC_FEATURE_MULTIPLIERS, hiddenRoleWeights: SPEC_HIDDEN_ROLE_WEIGHTS };

export type BreakdownKind = 'stall' | 'exception' | 'lineFailure';

export interface GameResult {
  readonly seed: number;
  readonly winner?: 'village' | 'wolf';
  readonly days: number;
  readonly breakdown?: { readonly kind: BreakdownKind; readonly message: string };
  /** 各日の、人狼度の上位（生存する人狼の数だけ）に入った人狼の割合。 */
  readonly topHits: readonly number[];
  readonly ms: number;
  /** 会話と戦い方の指標の数（metrics.ts）。 */
  readonly counts?: Counts;
  /** 場面と食い違う発言の例。 */
  readonly falseLines?: readonly string[];
}

export interface ComboSummary {
  readonly preset: string;
  readonly difficulty: Difficulty;
  /** 人狼陣営だけ別の難易度にしたとき（強さの比べ）。 */
  readonly wolves?: Difficulty;
  readonly games: number;
  readonly villageWins: number;
  readonly villageWinRate: number;
  readonly breakdowns: Readonly<Record<BreakdownKind, number>>;
  readonly wolvesInTopRate: number;
  readonly averageDays: number;
  readonly averageMs: number;
  /** 破綻の例（シードつき。最大5件）。 */
  readonly examples: readonly { seed: number; kind: BreakdownKind; message: string }[];
  /** 会話と戦い方の指標の数の合計。割合は metrics.ts の METRICS で計算する。 */
  readonly counts: Counts;
  /** 場面と食い違う発言の例（シードつき。最大5件）。 */
  readonly falseLines: readonly { seed: number; line: string }[];
}

/** 性格ごとの、キャラの副題（同じ性格のキャラを順に使う）。 */
const SUBTITLES = Object.fromEntries(
  PERSONALITIES.map((p) => [
    p,
    (characters as CharactersContent).characters.filter((c) => c.personality === p).map((c) => c.subtitle),
  ]),
);

function profilesFor(players: readonly PlayerId[], seed: number): Record<PlayerId, CpuProfile> {
  const out: Record<PlayerId, CpuProfile> = {};
  players.forEach((p, i) => {
    const personality = PERSONALITIES[(i + seed) % PERSONALITIES.length]!;
    out[p] = {
      personality,
      params: specPersonality(personality),
      gender: (i * 7 + seed) % 2 ? 'female' : 'male',
      subtitle: SUBTITLES[personality]![(Math.floor(i / 4) + seed) % SUBTITLES[personality]!.length]!,
    };
  });
  return out;
}

/**
 * 投票の前の、公開情報だけの推理。人狼度の上位に入った人狼の割合と、推理の特徴が人狼とそれ以外に付いた数を返す
 * （特徴の倍率 rules.v1.json の multiplier が、実際の付き方の比と合っているかを見る）。
 */
function beforeVote(
  state: SoloState,
  board: Board,
  regulation: Regulation,
): { hit: number; features: Counts } | undefined {
  const alive = alivePlayers(board);
  const isWolf = (p: PlayerId) => state.secrets.roles[p] === 'werewolf';
  const wolves = alive.filter(isWolf);
  if (wolves.length === 0) return undefined;
  const w = weighInference(board, EMPTY_KNOWLEDGE, regulation, VIEW);
  const top = [...alive]
    .sort((a, b) => (w.players[b]?.wolf ?? 0) - (w.players[a]?.wolf ?? 0))
    .slice(0, wolves.length);
  const features: Counts = {};
  const inc = (k: string) => {
    features[k] = (features[k] ?? 0) + 1;
  };
  for (const p of alive) {
    if (w.players[p]?.status !== 'estimate') continue;
    const side = isWolf(p) ? 'wolf' : 'other';
    inc(`feature:${side}`);
    for (const f of new Set((w.players[p]?.evidence ?? []).map((e) => e.feature)))
      inc(`feature:${side}:${f}`);
  }
  return { hit: top.filter(isWolf).length / wolves.length, features };
}

/** 1手ごとの様子（transcript.ts が1ゲームを読める形に書き出すのに使う）。 */
export interface Step {
  readonly state: SoloState;
  readonly facts: readonly Fact[];
  readonly spoken: readonly CpuUtterance[];
  readonly personalities: Readonly<Record<PlayerId, string>>;
}

/**
 * 1ゲーム。例外・止まり・文にできない意図は破綻として返す（投げない）。
 * wolfDifficulty を渡すと、人狼陣営だけその難易度で動かす（難易度の強さの比べ）。
 */
export function playGame(
  regulation: Regulation,
  difficulty: Difficulty,
  seed: number,
  rounds = DEFAULT_ROUNDS,
  wolfDifficulty?: Difficulty,
  watch?: (step: Step) => void,
): GameResult {
  const t0 = performance.now();
  const total = Object.values(regulation.roles).reduce((a, b) => a + b, 0);
  const players = firstPlayers(total);
  const topHits: number[] = [];
  let state: SoloState | undefined;
  try {
    state = startSolo({ players, you: players[0]!, regulation, seed, rng: createRng, rounds });
    const { roles } = state.secrets;
    const profiles = profilesFor(players, seed);
    // 強さの比べ: 人狼陣営（人狼と狂人）だけ別の難易度にする
    if (wolfDifficulty)
      for (const p of players)
        if (roles[p] === 'werewolf' || roles[p] === 'madman')
          profiles[p] = { ...profiles[p]!, difficulty: wolfDifficulty };
    const brain = createCpuBrain({
      profiles,
      sets: SETS,
      view: VIEW,
      difficulty,
      nameOf: (p) => String(p),
    });
    const collector = createCollector(
      roles,
      Object.fromEntries(
        players.map((p) => [p, `${profiles[p]!.personality}/${profiles[p]!.subtitle ?? ''}`]),
      ),
    );
    let measured = -1;
    for (let step = 0; step < STEP_LIMIT; step++) {
      const w = awaiting(state);
      if ((state.clock.phase === 'vote' || state.clock.phase === 'runoff') && measured !== state.clock.day) {
        measured = state.clock.day;
        const seen = beforeVote(state, boardOf(state), regulation);
        if (seen) {
          topHits.push(seen.hit);
          addCounts(collector.counts, seen.features);
        }
      }
      if (w.kind === 'ended') {
        const failures = brain.failures.length;
        return {
          seed,
          winner: w.winner,
          days: state.clock.day,
          topHits,
          ms: performance.now() - t0,
          counts: collector.finish(boardOf(state), w.winner),
          falseLines: collector.examples,
          ...(failures > 0
            ? {
                breakdown: {
                  kind: 'lineFailure',
                  message: `必ず話すはずの意図が文にならない: ${brain.failures.map((f) => f.category).join(',')}`,
                },
              }
            : {}),
        };
      }
      const board = boardOf(state);
      const ctx = { state, board, rng: state.rng(seed ^ step) };
      const logged = state.log.length;
      const spoken = brain.utterances.length;
      if (w.kind === 'auto') state = apply(state, { type: 'advance' }, brain);
      else if (w.kind === 'talk') state = apply(state, { type: 'nextRound' }, brain);
      else if (w.kind === 'vote')
        state = apply(state, { type: 'vote', target: brain.vote(ctx, state.you, w.candidates) }, brain);
      else
        state = apply(
          state,
          { type: 'night', target: brain.night(ctx, state.you, w.action, w.candidates) },
          brain,
        );
      const facts = state.log.slice(logged).map((e) => e.fact);
      const said = brain.utterances.slice(spoken);
      collector.observe(board, state, facts, said);
      watch?.({
        state,
        facts,
        spoken: said,
        personalities: Object.fromEntries(
          players.map((p) => [p, `${profiles[p]!.personality} ${profiles[p]!.subtitle ?? ''}`]),
        ),
      });
    }
    return {
      seed,
      days: state.clock.day,
      topHits,
      ms: performance.now() - t0,
      breakdown: { kind: 'stall', message: `${STEP_LIMIT}手で終わらない（${state.clock.phase}）` },
    };
  } catch (e) {
    return {
      seed,
      days: state?.clock.day ?? 0,
      topHits,
      ms: performance.now() - t0,
      breakdown: { kind: 'exception', message: e instanceof Error ? e.message : String(e) },
    };
  }
}

export function summarize(
  preset: string,
  difficulty: Difficulty,
  results: readonly GameResult[],
  wolves?: Difficulty,
): ComboSummary {
  const breakdowns: Record<BreakdownKind, number> = { stall: 0, exception: 0, lineFailure: 0 };
  for (const r of results) if (r.breakdown) breakdowns[r.breakdown.kind]++;
  const finished = results.filter((r) => !r.breakdown);
  const villageWins = finished.filter((r) => r.winner === 'village').length;
  const hits = results.flatMap((r) => r.topHits);
  const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  return {
    preset,
    difficulty,
    ...(wolves ? { wolves } : {}),
    games: results.length,
    villageWins,
    villageWinRate: finished.length ? villageWins / finished.length : 0,
    breakdowns,
    wolvesInTopRate: mean(hits),
    averageDays: mean(finished.map((r) => r.days)),
    averageMs: mean(results.map((r) => r.ms)),
    examples: results
      .filter((r) => r.breakdown)
      .slice(0, 5)
      .map((r) => ({ seed: r.seed, kind: r.breakdown!.kind, message: r.breakdown!.message })),
    counts: results.reduce<Counts>((sum, r) => addCounts(sum, r.counts ?? {}), {}),
    falseLines: results
      .flatMap((r) => (r.falseLines ?? []).slice(0, 1).map((line) => ({ seed: r.seed, line })))
      .slice(0, 5),
  };
}

export interface SelfplayConfig {
  readonly games: number;
  readonly presets: readonly number[];
  readonly difficulties: readonly Difficulty[];
  readonly seed: number;
  readonly rounds?: number;
  readonly presetTable: Readonly<Record<number, Regulation>>;
}

export function runSelfplay(config: SelfplayConfig): ComboSummary[] {
  const out: ComboSummary[] = [];
  for (const n of config.presets) {
    const regulation = config.presetTable[n];
    if (!regulation) throw new Error(`プリセットがない: ${n}人村`);
    for (const difficulty of config.difficulties) {
      const results: GameResult[] = [];
      for (let g = 0; g < config.games; g++)
        results.push(playGame(regulation, difficulty, config.seed + g, config.rounds));
      out.push(summarize(regulation.name, difficulty, results));
    }
  }
  return out;
}

/** CPU-16 の目標（村人陣営の勝率35〜65%・破綻0件）。 */
export const WIN_RATE_RANGE = [0.35, 0.65] as const;
/** 勝率の目標を確かめるプリセット（ほかの構成は仮のものなので、数字だけ見る）。 */
export const ASSERTED_PRESETS: readonly string[] = ['9人村', '12人村'];

/** 毎晩のシード: 日本時間の日付ごとに1万ずつずらす（同じ晩なら何度回しても同じ対戦になる）。 */
export function nightlySeed(now: Date): number {
  const day = Math.floor((now.getTime() + 9 * 3_600_000) / 86_400_000);
  return day * 10_000 + 1;
}

export function totalBreakdowns(s: ComboSummary): number {
  return s.breakdowns.stall + s.breakdowns.exception + s.breakdowns.lineFailure;
}
