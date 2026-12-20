import type { Board } from '../board';
import type { Difficulty } from '../content';
import { chance, type Rng } from '../gm/rng';
import { topLines } from '../inference/lines';
import type { WeighedInference } from '../inference/weights';
import type { Knowledge, PlayerId } from '../types';
import type { CpuIntent } from './intent';

/**
 * 難易度（仕様 6.6、設計 7.3。CPU-14）。
 * 初級: 確定情報だけ（特徴なし）。人狼の CPU はときどき、わざと矛盾したことを言う。騙りは少なめ（planFakeClaims）
 * 中級: 確定情報と特徴。性格どおりに騙る
 * 上級: 中級に加え、ライン分析で見立てを補い、吊り数を数える。人狼は仲間と票を分け、余裕があればパワープレイ
 */
export interface DifficultyProfile {
  /** 発言・投票の特徴を見立てに使う。 */
  readonly useFeatures: boolean;
  /** ライン分析で見立てを補う。 */
  readonly useLines: boolean;
  /** 人狼の CPU が、わざと矛盾したことを言う確率（1回の発言ごと）。 */
  readonly blunderRate: number;
  /** 騙りの確率にかける数。 */
  readonly fakeRateScale: number;
  /** 人狼は仲間と同じ人に票を入れない（票を分ける）。 */
  readonly splitWolfVotes: boolean;
  /** 人狼陣営が数で上回ったら、自分からパワープレイを持ちかける。 */
  readonly powerPlay: boolean;
  /** 吊り数に余裕があれば、偽らしい占い師 CO を先に吊る（ローラー）。 */
  readonly countExecutions: boolean;
}

export const DIFFICULTY_PROFILES: Readonly<Record<Difficulty, DifficultyProfile>> = {
  easy: {
    useFeatures: false,
    useLines: false,
    blunderRate: 0.25,
    fakeRateScale: 0.5,
    splitWolfVotes: false,
    powerPlay: false,
    countExecutions: false,
  },
  normal: {
    useFeatures: true,
    useLines: false,
    blunderRate: 0,
    fakeRateScale: 1,
    splitWolfVotes: false,
    powerPlay: false,
    countExecutions: false,
  },
  hard: {
    useFeatures: true,
    useLines: true,
    blunderRate: 0,
    fakeRateScale: 1,
    splitWolfVotes: true,
    powerPlay: true,
    countExecutions: true,
  },
};

export const profileOf = (difficulty: Difficulty | undefined): DifficultyProfile =>
  DIFFICULTY_PROFILES[difficulty ?? 'normal'];

/** ラインの相手が怪しいほど怪しむ（上級）。ラインの重み1につき、相手の人狼度に比例して最大 log 1.3。 */
export const LINE_SUSPICION = Math.log(1.3);

/** 上級の見立ての補い: 怪しい人とラインがある人の対数倍率。 */
export function lineExtras(board: Board, base: WeighedInference): Record<PlayerId, number> {
  const out: Record<PlayerId, number> = {};
  for (const l of topLines(board, undefined, { limit: 10, includeDead: true })) {
    const wa = base.result.wolf[l.a] ?? 0;
    const wb = base.result.wolf[l.b] ?? 0;
    out[l.a] = (out[l.a] ?? 0) + LINE_SUSPICION * l.weight * wb;
    out[l.b] = (out[l.b] ?? 0) + LINE_SUSPICION * l.weight * wa;
  }
  return out;
}

/**
 * 初級の人狼の「わざと矛盾したこと」。疑われている仲間を庇うか、前に庇った人を急に疑う。
 * どちらも盤面の特徴（黒を庇う・理由のない意見の変更）になり、見つけやすくなる。
 */
export function blunder(
  intent: CpuIntent,
  board: Board,
  knowledge: Knowledge,
  rng: Rng,
  rate: number,
): CpuIntent {
  if (knowledge.role !== 'werewolf' || intent.mustSpeak || rate <= 0 || !chance(rng, rate)) return intent;
  const self = intent.self;
  const mates = knowledge.wolfMates ?? [];
  const alive = (p: PlayerId) => board.status[p]?.alive !== false;
  const suspectedMate = mates.find(
    (m) => alive(m) && board.relations.some((r) => r.to === m && r.type === 'suspect'),
  );
  if (suspectedMate !== undefined)
    return { ...intent, category: 'defend', utterance: 'defend', target: suspectedMate, speak: true };
  const defended = board.relations
    .filter((r) => r.from === self && r.type === 'defend' && alive(r.to))
    .at(-1);
  if (defended)
    return { ...intent, category: 'suspect', utterance: 'suspect', target: defended.to, speak: true };
  return intent;
}
