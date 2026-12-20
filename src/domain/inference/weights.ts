import type { Board } from '../board';
import type { FeatureId } from '../content';
import type { ClaimableRole, Knowledge, PlayerId, Regulation } from '../types';
import { buildTable, evaluateTable, type EnumerationTable } from './enumerate';
import { countFeatures, logMultipliersOf, strongestEvidence, type Evidence } from './features';
import { DEFAULT_LINE_WEIGHTS, type LineWeights } from './lines';
import { premisesOf } from './premises';
import type { InferenceOptions, InferenceResult, MultiplierScope } from './types';

/**
 * 重み付きの推理（設計 6.2、仕様 5.4・5.7。INF-05）。
 * 盤面から特徴を数えて L_j を作り、人狼の組 W の重みに掛ける（DEC-07: 既定は W だけ）。
 * 表示用に、確白・確黒、5%刻みの丸め、根拠1行、初日の「情報不足」を付ける。
 */

export type FeatureMultipliers = Readonly<Record<FeatureId, { readonly multiplier: number }>>;

export interface WeightOptions {
  /** 特徴の倍率（rules.v1.json の features）。 */
  readonly features: FeatureMultipliers;
  readonly lineWeights?: LineWeights;
  /** 表示の刻み（既定 0.05）。 */
  readonly displayStep?: number;
  readonly scope?: MultiplierScope;
  /** 役職の本物が潜伏している内訳の重み（rules.v1.json の hiddenRoleWeights。ADR 0005）。 */
  readonly hiddenRoleWeights?: InferenceOptions['hiddenRoleWeights'];
  /** false なら特徴を使わず、確定情報だけで推理する（初級の CPU。仕様 6.6）。 */
  readonly useFeatures?: boolean;
  /** 特徴の外から足す対数倍率（CPU の質問に答えない人への疑いなど。CPU-03）。 */
  readonly extraLogMultipliers?: Readonly<Record<PlayerId, number>>;
  /** 列挙の表（CPU ごとの見立てで共有するとき）。 */
  readonly table?: EnumerationTable;
}

export type AssessmentStatus = 'confirmedWhite' | 'confirmedBlack' | 'estimate';

export interface Assessment {
  /** 人狼度（重み付き）。 */
  readonly wolf: number;
  /** 表示用に丸めた人狼度（確定でないときは 0 と 1 にしない）。 */
  readonly display: number;
  readonly madman: number;
  readonly status: AssessmentStatus;
  /** 根拠（倍率への影響が最も大きい特徴）。 */
  readonly reason?: Evidence;
  readonly evidence: readonly Evidence[];
  /** 対数倍率 L_j。 */
  readonly logMultiplier: number;
}

export interface WeighedInference {
  /** 重み付きの結果。 */
  readonly result: InferenceResult;
  /** 重みなしの結果（確白・確黒の判定に使う）。 */
  readonly base: InferenceResult;
  readonly players: Readonly<Record<PlayerId, Assessment>>;
  readonly claimTruth: Readonly<Record<ClaimableRole, Readonly<Record<PlayerId, number>>>>;
  /** 内訳が0件（入力誤りの可能性。INF-07）。 */
  readonly zero: boolean;
  /** 初日で確定情報が少ない（人狼度を出さない。仕様 5.7）。 */
  readonly insufficient: boolean;
}

const EPS = 1e-9;

/** 表示の丸め（刻みの倍数。確定でなければ 0 と 1 にしない）。 */
export function roundForDisplay(p: number, step = 0.05, confirmed = false): number {
  if (confirmed) return p >= 0.5 ? 1 : 0;
  const r = Math.round(p / step) * step;
  const clamped = Math.min(1 - step, Math.max(step, r));
  return Math.round(clamped * 1e6) / 1e6;
}

/** 初日で確定情報が少ないか（結果も死者もない1日目まで）。 */
export function isInsufficient(board: Board): boolean {
  return board.day <= 1 && board.results.length === 0 && board.deaths.length === 0;
}

export function weighInference(
  board: Board,
  knowledge: Knowledge,
  regulation: Regulation,
  opts: WeightOptions,
): WeighedInference {
  const table = opts.table ?? buildTable(premisesOf(board), regulation);
  const base = evaluateTable(table, knowledge);
  const confirmedBlack = new Set(
    board.players.filter((p) => base.count > 0 && (base.wolf[p] ?? 0) >= 1 - EPS),
  );
  const evidence =
    opts.useFeatures === false
      ? Object.fromEntries(board.players.map((p) => [p, [] as Evidence[]]))
      : countFeatures(board, { confirmedBlack, lineWeights: opts.lineWeights ?? DEFAULT_LINE_WEIGHTS });
  const L = logMultipliersOf(evidence, opts.features);
  for (const [p, x] of Object.entries(opts.extraLogMultipliers ?? {}) as [PlayerId, number][])
    L[p] = (L[p] ?? 0) + x;
  const result = evaluateTable(table, knowledge, {
    logMultipliers: L,
    multiplierScope: opts.scope ?? 'wolves',
    ...(opts.hiddenRoleWeights ? { hiddenRoleWeights: opts.hiddenRoleWeights } : {}),
  });

  const players: Record<PlayerId, Assessment> = {};
  for (const p of board.players) {
    const black = confirmedBlack.has(p);
    const white = base.count > 0 && (base.wolf[p] ?? 0) <= EPS && (base.madman[p] ?? 0) <= EPS;
    const wolf = result.wolf[p] ?? 0;
    const reason = strongestEvidence(evidence[p] ?? [], opts.features);
    players[p] = {
      wolf,
      display: roundForDisplay(wolf, opts.displayStep, black || white),
      madman: result.madman[p] ?? 0,
      status: black ? 'confirmedBlack' : white ? 'confirmedWhite' : 'estimate',
      ...(reason ? { reason } : {}),
      evidence: evidence[p] ?? [],
      logMultiplier: L[p] ?? 0,
    };
  }
  return {
    result,
    base,
    players,
    claimTruth: result.claimTruth,
    zero: base.count === 0,
    insufficient: isInsufficient(board),
  };
}
