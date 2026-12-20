/**
 * 自動対戦の仕組み（CPU-15。設計 12.1・仕様 11.1）。全員を CPU にして N 戦し、
 * 村人陣営の勝率・破綻（進行が止まる・不正な行動・例外・必ず話すはずの文がない）・各日の人狼度の上位に人狼が入る割合・平均日数を出す。
 */
import { performance } from 'node:perf_hooks';
import cpuLines from '../../content/cpu-lines.v2.json';
import { createRng } from '../../src/app/shared/rng';
import { alivePlayers } from '../../src/domain/board/board';
import type { CpuLinesContent, Difficulty } from '../../src/domain/content';
import { createCpuBrain, type CpuProfile } from '../../src/domain/cpu/brain';
import { apply, awaiting, boardOf, startSolo, type SoloState } from '../../src/domain/gm/engine';
import { weighInference } from '../../src/domain/inference/weights';
import { firstPlayers } from '../../src/domain/test-support/builders';
import {
  SPEC_FEATURE_MULTIPLIERS,
  SPEC_HIDDEN_ROLE_WEIGHTS,
  specPersonality,
} from '../../src/domain/test-support/rules';
import { EMPTY_KNOWLEDGE, PERSONALITIES, type PlayerId, type Regulation } from '../../src/domain/types';

export const STEP_LIMIT = 5000;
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
}

export interface ComboSummary {
  readonly preset: string;
  readonly difficulty: Difficulty;
  readonly games: number;
  readonly villageWins: number;
  readonly villageWinRate: number;
  readonly breakdowns: Readonly<Record<BreakdownKind, number>>;
  readonly wolvesInTopRate: number;
  readonly averageDays: number;
  readonly averageMs: number;
  /** 破綻の例（シードつき。最大5件）。 */
  readonly examples: readonly { seed: number; kind: BreakdownKind; message: string }[];
}

function profilesFor(players: readonly PlayerId[], seed: number): Record<PlayerId, CpuProfile> {
  const out: Record<PlayerId, CpuProfile> = {};
  players.forEach((p, i) => {
    const personality = PERSONALITIES[(i + seed) % PERSONALITIES.length]!;
    out[p] = {
      personality,
      params: specPersonality(personality),
      gender: (i * 7 + seed) % 2 ? 'female' : 'male',
    };
  });
  return out;
}

function topHit(state: SoloState, regulation: Regulation): number | undefined {
  const board = boardOf(state);
  const alive = alivePlayers(board);
  const wolves = alive.filter((p) => state.secrets.roles[p] === 'werewolf');
  if (wolves.length === 0) return undefined;
  const w = weighInference(board, EMPTY_KNOWLEDGE, regulation, VIEW);
  const top = [...alive]
    .sort((a, b) => (w.players[b]?.wolf ?? 0) - (w.players[a]?.wolf ?? 0))
    .slice(0, wolves.length);
  return top.filter((p) => wolves.includes(p)).length / wolves.length;
}

/** 1ゲーム。例外・止まり・文にできない意図は破綻として返す（投げない）。 */
export function playGame(
  regulation: Regulation,
  difficulty: Difficulty,
  seed: number,
  rounds = 4,
): GameResult {
  const t0 = performance.now();
  const total = Object.values(regulation.roles).reduce((a, b) => a + b, 0);
  const players = firstPlayers(total);
  const topHits: number[] = [];
  let state: SoloState | undefined;
  try {
    const brain = createCpuBrain({
      profiles: profilesFor(players, seed),
      sets: SETS,
      view: VIEW,
      difficulty,
      nameOf: (p) => String(p),
    });
    state = startSolo({ players, you: players[0]!, regulation, seed, rng: createRng, rounds });
    let measured = -1;
    for (let step = 0; step < STEP_LIMIT; step++) {
      const w = awaiting(state);
      if ((state.clock.phase === 'vote' || state.clock.phase === 'runoff') && measured !== state.clock.day) {
        measured = state.clock.day;
        const hit = topHit(state, regulation);
        if (hit !== undefined) topHits.push(hit);
      }
      if (w.kind === 'ended') {
        const failures = brain.failures.length;
        return {
          seed,
          winner: w.winner,
          days: state.clock.day,
          topHits,
          ms: performance.now() - t0,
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
      const ctx = { state, board: boardOf(state), rng: state.rng(seed ^ step) };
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

export function totalBreakdowns(s: ComboSummary): number {
  return s.breakdowns.stall + s.breakdowns.exception + s.breakdowns.lineFailure;
}
