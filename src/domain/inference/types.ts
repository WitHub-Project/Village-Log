import type { ClaimableRole, PlayerId } from '../types';

/**
 * 倍率を掛ける範囲（GAP-10・DEC-07）。
 * wolves は人狼の組 W だけ（設計 6.2。既定）、wolfSide は人狼陣営（人狼＋狂人。仕様 5.4）。
 */
export type MultiplierScope = 'wolves' | 'wolfSide';

export interface InferenceOptions {
  /** 各人の対数倍率 L_j（設計 6.2）。無ければ 0。 */
  readonly logMultipliers?: Readonly<Record<PlayerId, number>>;
  readonly multiplierScope?: MultiplierScope;
  /**
   * 役職の本物が潜伏している（CO も結果の申告もしていない）内訳に掛ける重み（0 より大きく 1 以下。既定は 1）。
   * 本物の占い師はふつう初日に名乗るので、潜伏の内訳を軽くする（ADR 0005）。
   */
  readonly hiddenRoleWeights?: Readonly<Partial<Record<ClaimableRole, number>>>;
}

/** 潜伏の重みの対数（役職ごと）。 */
export function hiddenLogWeights(options: InferenceOptions): Record<ClaimableRole, number> {
  const out = { seer: 0, medium: 0, knight: 0 };
  for (const r of ['seer', 'medium', 'knight'] as const) {
    const w = options.hiddenRoleWeights?.[r] ?? 1;
    if (!(w > 0 && w <= 1)) throw new Error(`潜伏の重みは 0 より大きく 1 以下（${r}: ${w}）`);
    out[r] = Math.log(w);
  }
  return out;
}

/** 推理の結果（オラクルと高速版で同じ形）。 */
export interface InferenceResult {
  /** 確定情報と矛盾しない内訳（役職の割り当て）の数。重みを掛けない数。 */
  readonly count: number;
  /** 重みの合計の対数（内訳が0件なら -Infinity）。 */
  readonly logWeight: number;
  /** 各人が人狼である確率（人狼度）。 */
  readonly wolf: Readonly<Record<PlayerId, number>>;
  /** 各人が狂人である確率。 */
  readonly madman: Readonly<Record<PlayerId, number>>;
  /** 役職ごとの、各 CO 者が本物である確率（真贋）。 */
  readonly claimTruth: Readonly<Record<ClaimableRole, Readonly<Record<PlayerId, number>>>>;
}
