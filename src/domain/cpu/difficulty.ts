import type { Board } from '../board';
import type { Difficulty } from '../content';
import { chance, type Rng } from '../gm/rng';
import { topLines } from '../inference/lines';
import type { WeighedInference } from '../inference/weights';
import type { Knowledge, PlayerId, RelationType } from '../types';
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
  /** 人狼は仲間と票を分ける: 仲間がこの数だけ入れた人には入れない（0 は分けない）。 */
  readonly wolfVoteCap: number;
  /** 人狼が投票で仲間を守る（仲間を避け、吊られそうな仲間には合わせる）。 */
  readonly wolvesProtectMates: boolean;
  /** 人狼以外を処刑すれば勝てる日に、人狼どうしで票をまとめる（宣言より優先する）。 */
  readonly wolvesCloseOut: boolean;
  /** 人狼が襲撃で、仲間を知っている見立てから本物の占い師・霊能者を見分ける（しなければ村人と同じ見立て）。 */
  readonly wolvesReadClaims: boolean;
  /** 人狼が、最初の護衛の夜に、守られていそうな占い師・霊能者を避けて襲撃する割合。 */
  readonly dodgesGuard: number;
  /** 騙る人狼が、1ラウンド待って、本物の占い師に対抗が出ていないときだけ名乗る割合。 */
  readonly wolfWaitsToFake: number;
  /** 騙りの占い師が、自分の言った結果に合わせて投票する。 */
  readonly fakersStayTrue: boolean;
  /** きょう名乗った騎士 CO（対抗も黒もない）に、票を入れるのをやめる割合。 */
  readonly heedsKnight: number;
  /** 狂人が投票で白い人（村人らしい人）を狙う。 */
  readonly madmanTargetsWhites: boolean;
  /** 村人陣営の投票で、その日の投票宣言の多い人に寄せる重み（宣言の割合にかける）。 */
  readonly followCrowd: number;
  /** 人狼陣営が数で上回ったら、自分からパワープレイを持ちかける。 */
  readonly powerPlay: boolean;
  /** 吊り数に余裕があれば、偽らしい占い師 CO を先に吊る（ローラー）。 */
  readonly countExecutions: boolean;
}

export const DIFFICULTY_PROFILES: Readonly<Record<Difficulty, DifficultyProfile>> = {
  easy: {
    useFeatures: false,
    useLines: false,
    blunderRate: 1,
    fakeRateScale: 0.1,
    wolfVoteCap: 0,
    wolvesProtectMates: false,
    wolvesCloseOut: false,
    wolvesReadClaims: false,
    dodgesGuard: 0,
    wolfWaitsToFake: 0,
    fakersStayTrue: false,
    heedsKnight: 0.3,
    madmanTargetsWhites: false,
    followCrowd: 1,
    powerPlay: false,
    countExecutions: false,
  },
  normal: {
    useFeatures: true,
    useLines: false,
    blunderRate: 0,
    fakeRateScale: 1,
    wolfVoteCap: 0,
    wolvesProtectMates: true,
    wolvesCloseOut: true,
    wolvesReadClaims: true,
    dodgesGuard: 0,
    wolfWaitsToFake: 0.5,
    fakersStayTrue: true,
    heedsKnight: 0.5,
    madmanTargetsWhites: true,
    followCrowd: 0,
    powerPlay: false,
    countExecutions: false,
  },
  hard: {
    useFeatures: true,
    useLines: true,
    blunderRate: 0,
    fakeRateScale: 1,
    wolfVoteCap: 1,
    wolvesProtectMates: true,
    wolvesCloseOut: true,
    wolvesReadClaims: true,
    dodgesGuard: 0.5,
    wolfWaitsToFake: 1,
    fakersStayTrue: true,
    heedsKnight: 1,
    madmanTargetsWhites: true,
    followCrowd: 0,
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
  // 同じ人への同じわざとは、1日に1回だけ（同じ文をくり返さない。ADR 0024）
  const today = (type: RelationType, to: PlayerId) =>
    board.relations.some((r) => r.from === self && r.to === to && r.type === type && r.day === board.day);
  const suspectedMate = mates.find(
    (m) =>
      alive(m) &&
      board.relations.some((r) => r.to === m && r.type === 'suspect') &&
      !today('defend', m) &&
      !today('suspect', m),
  );
  if (suspectedMate !== undefined)
    return { ...intent, category: 'defend', utterance: 'defend', target: suspectedMate };
  const defended = board.relations
    .filter((r) => r.from === self && r.type === 'defend' && alive(r.to) && r.day < board.day)
    .filter((r) => !today('suspect', r.to) && !today('defend', r.to))
    .at(-1);
  if (defended) return { ...intent, category: 'suspect', utterance: 'suspect', target: defended.to };
  return intent;
}
