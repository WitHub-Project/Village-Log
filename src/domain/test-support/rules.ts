import type { FeatureId } from '../content';

/** 特徴の倍率の初期値（仕様 5.4。確黒とのラインは仮に1.3）。rules.v1.json（CNT-08）と同じ値にする。 */
export const SPEC_FEATURE_MULTIPLIERS: Readonly<Record<FeatureId, { readonly multiplier: number }>> = {
  defendedBlack: { multiplier: 1.5 },
  lateVoteChange: { multiplier: 1.3 },
  quiet: { multiplier: 1.2 },
  unexplainedFlip: { multiplier: 1.3 },
  followerOnly: { multiplier: 1.2 },
  votedWithBlack: { multiplier: 1.4 },
  earlySuspectedBlack: { multiplier: 0.7 },
  lineWithBlack: { multiplier: 1.3 },
};
