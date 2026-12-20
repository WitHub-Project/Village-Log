import { applyFact, effectiveEntries, emptyBoard, type FactLog } from '../board';
import type { FactEntry, FactKind, Knowledge, PlayerId, Regulation } from '../types';
import { infer } from './enumerate';
import type { InferenceOptions } from './types';

/**
 * 内訳が0件のときの入力誤りの候補（設計 6.5、仕様 5.7。INF-07）。
 * 最後に確定した事実から順に1件ずつ外して数え直し、内訳が残るものを「この事実を確認してください」として返す。
 */

/** 推理に効く事実の種類。 */
const RELEVANT: ReadonlySet<FactKind> = new Set<FactKind>([
  'co',
  'coWithdraw',
  'divine',
  'medium',
  'guardClaim',
  'execute',
  'attack',
  'suddenDeath',
]);

export interface SuspectFact {
  readonly entry: FactEntry;
  /** その事実を外したときの内訳の数。 */
  readonly count: number;
}

export interface ZeroDiagnosis {
  /** 外すと内訳が残る事実（新しい順）。 */
  readonly suspects: readonly SuspectFact[];
  /** 見直しを促す直近の確定情報（新しい順）。1件外すだけで直らないときの一覧。 */
  readonly recent: readonly FactEntry[];
}

export interface ZeroOptions {
  /** 返す候補の数（既定3）。 */
  readonly maxSuspects?: number;
  /** 外して試す事実の数（新しい方から。既定20）。 */
  readonly lookback?: number;
  /** 直近の一覧の数（既定5）。 */
  readonly recent?: number;
  readonly inference?: InferenceOptions;
}

/** 内訳が0件なら診断を返し、内訳が残っていれば null。 */
export function diagnoseZero(
  players: readonly PlayerId[],
  log: FactLog,
  knowledge: Knowledge,
  regulation: Regulation,
  opts: ZeroOptions = {},
): ZeroDiagnosis | null {
  const entries = effectiveEntries(log);
  const count = (skip: FactEntry | undefined) =>
    infer(
      entries.filter((e) => e !== skip).reduce((b, e) => applyFact(b, e.id, e.fact), emptyBoard(players)),
      knowledge,
      regulation,
      opts.inference,
    ).count;
  if (count(undefined) > 0) return null;

  const relevant = entries.filter((e) => RELEVANT.has(e.fact.kind)).reverse();
  const suspects: SuspectFact[] = [];
  for (const entry of relevant.slice(0, opts.lookback ?? 20)) {
    const c = count(entry);
    if (c > 0) suspects.push({ entry, count: c });
    if (suspects.length >= (opts.maxSuspects ?? 3)) break;
  }
  return { suspects, recent: relevant.slice(0, opts.recent ?? 5) };
}
