import type { ContradictionId, ContradictionRule, FeatureId, PersonalityParams } from '../content';
import type { Personality } from '../types';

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

/** 矛盾ルールの初期値（仕様 5.3）。rules.v1.json（CNT-08）と同じ値にする。 */
export const SPEC_CONTRADICTIONS: Readonly<Record<ContradictionId, ContradictionRule>> = {
  'C-01': {
    severity: 'caution',
    enabled: true,
    disabledFor: [],
    message: '{役職}COが{数}人。どちらかは役職を騙っている',
  },
  'C-02': { severity: 'definite', enabled: true, disabledFor: [], message: 'このCOの数では内訳が合いません' },
  'C-03': {
    severity: 'definite',
    enabled: true,
    disabledFor: [],
    message: '{A}さんへの{B}さんの結果が前回と逆',
  },
  'C-04': {
    severity: 'definite',
    enabled: true,
    disabledFor: [],
    message: '襲撃された{A}さんに黒を出した{B}さんは偽物',
  },
  'C-05': { severity: 'definite', enabled: true, disabledFor: [], message: '{A}さんの{役職}COは偽物です' },
  'C-06': {
    severity: 'caution',
    enabled: true,
    disabledFor: [],
    message: '{B}さんが、自分で白を出した{A}さんを疑っている',
  },
  'C-07': { severity: 'caution', enabled: true, disabledFor: [], message: '{A}さんは宣言と違う人に投票' },
  'C-08': {
    severity: 'caution',
    enabled: true,
    disabledFor: [],
    message: '{A}さんが「{B}さん{前}」から「{後}」に変更',
  },
  'C-09': {
    severity: 'caution',
    enabled: true,
    disabledFor: [],
    message: '{A}さんへの占いと霊能の結果が食い違う。どちらかが偽物',
  },
  'C-10': {
    severity: 'caution',
    enabled: true,
    disabledFor: [],
    message: '今日は最終日。間違えると人狼の勝ち',
  },
};

/** 性格の数値（付録B.3。personalities.v1.json と同じ値）。 */
export function specPersonality(id: Personality): PersonalityParams {
  const i = { calm: 0, bold: 1, careful: 2, chatty: 3 }[id];
  return {
    id,
    label: ['穏やか', '強気', '慎重', 'おしゃべり'][i]!,
    description: '',
    firstPerson: { male: 'わたし', female: 'わたし' },
    callStyle: id === 'bold' ? 'plain' : 'san',
    speakProbability: [0.5, 0.6, 0.4, 0.8][i]!,
    suspicionThreshold: [0.4, 0.25, 0.4, 0.3][i]!,
    minEvidence: id === 'careful' ? 2 : 0,
    opinionFlexibility: [0.7, 0.2, 0.4, 0.8][i]!,
    fakeSeerRateAsWolf: [0.2, 0.6, 0.3, 0.4][i]!,
    fakeRateAsMadman: [0.5, 0.8, 0.5, 0.7][i]!,
    voice: { pitch: 1, rate: 1 },
    color: '#888888',
  };
}

/** 潜伏の重みの初期値（ADR 0005。rules.v1.json と同じ値）。 */
export const SPEC_HIDDEN_ROLE_WEIGHTS = { seer: 0.05, medium: 0.25, knight: 1 } as const;
