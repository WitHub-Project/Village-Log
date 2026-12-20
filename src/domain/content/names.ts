import { invariant } from '../shared/assert';
import type { FactStatus, Gender, Personality, Role } from '../types';

/**
 * 日本語の値とコード名の対応（PLAN 付録A。CNT-01）。配信データの変換（content:build）と画面の表示が、ここだけを見る。
 */

export const ADVICE_TYPES = ['organize', 'ask', 'assert'] as const;
export type AdviceType = (typeof ADVICE_TYPES)[number];

export const ADVICE_LEVELS = ['beginner', 'common', 'intermediate'] as const;
export type AdviceLevel = (typeof ADVICE_LEVELS)[number];

export const ADVICE_STAGES = ['firstDay', 'midgame', 'morning', 'finalDay', 'beforeRunoff', 'any'] as const;
export type AdviceStage = (typeof ADVICE_STAGES)[number];

/** アドバイスの対象役職（全役職を含む）。 */
export type AdviceRole = Role | 'all';

export const LINE_GENDERS = ['any', 'male', 'female'] as const;
export type LineGender = (typeof LINE_GENDERS)[number];

export const DIFFICULTIES = ['easy', 'normal', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const PLAY_MODES = ['battle', 'practice', 'assist', 'recorder', 'review'] as const;
export type PlayMode = (typeof PLAY_MODES)[number];

export const TABLE_SHAPES = ['round', 'long', 'ushape'] as const;
export type TableShape = (typeof TABLE_SHAPES)[number];

export const FINDING_SEVERITIES = ['definite', 'caution'] as const;
export type FindingSeverity = (typeof FINDING_SEVERITIES)[number];

/** CPU セリフのカテゴリ（24種。PLAN 付録B.2）。 */
export const CPU_LINE_CATEGORIES = [
  'morningReaction',
  'executionReaction',
  'gameEnd',
  'lastWords',
  'roleCo',
  'resultReport',
  'voteDeclare',
  'proposeProgress',
  'requestTarget',
  'suspect',
  'defend',
  'agree',
  'question',
  'answer',
  'object',
  'truthAnalysis',
  'lineAnalysis',
  'breakdownAnalysis',
  'summarize',
  'changeOpinion',
  'hold',
  'userReaction',
  'chat',
  'powerPlay',
] as const;
export type CpuLineCategory = (typeof CPU_LINE_CATEGORIES)[number];

/** 発言の分類（仕様 5.2 の約25種）。 */
export const UTTERANCE_CATEGORIES = [
  'co',
  'coWithdraw',
  'divineReport',
  'mediumReport',
  'guardReport',
  'voteDeclare',
  'nonCo',
  'suspect',
  'defend',
  'agree',
  'object',
  'question',
  'answer',
  'proposeProgress',
  'summarize',
  'requestTarget',
  'truthAnalysis',
  'lineAnalysis',
  'breakdownAnalysis',
  'changeOpinion',
  'hold',
  'chat',
] as const;
export type UtteranceCategory = (typeof UTTERANCE_CATEGORIES)[number];

/** CPU セリフの差し込み欄（6種）。 */
export const CPU_SLOTS = ['target', 'target2', 'target3', 'count', 'color', 'role'] as const;
export type CpuSlot = (typeof CPU_SLOTS)[number];

/** 推理の特徴（仕様 5.4 の7項目＋確黒とのライン。INF-05）。 */
export const FEATURE_IDS = [
  'defendedBlack',
  'lateVoteChange',
  'quiet',
  'unexplainedFlip',
  'followerOnly',
  'votedWithBlack',
  'earlySuspectedBlack',
  'lineWithBlack',
] as const;
export type FeatureId = (typeof FEATURE_IDS)[number];

/** 矛盾検知のルール（仕様 5.3）。 */
export const CONTRADICTION_IDS = ['C-01', 'C-02', 'C-03', 'C-04', 'C-05', 'C-06', 'C-07', 'C-08', 'C-09', 'C-10'] as const;
export type ContradictionId = (typeof CONTRADICTION_IDS)[number];

/** 日本語 → コード。 */
export const JA = {
  role: { 村人: 'villager', 占い師: 'seer', 霊能者: 'medium', 騎士: 'knight', 人狼: 'werewolf', 狂人: 'madman' },
  adviceRole: {
    全役職: 'all',
    村人: 'villager',
    占い師: 'seer',
    霊能者: 'medium',
    騎士: 'knight',
    人狼: 'werewolf',
    狂人: 'madman',
  },
  team: { 村人陣営: 'village', 人狼陣営: 'wolf' },
  personality: { 穏やか: 'calm', 強気: 'bold', 慎重: 'careful', おしゃべり: 'chatty' },
  gender: { 男性: 'male', 女性: 'female' },
  lineGender: { 兼用: 'any', 男性: 'male', 女性: 'female' },
  adviceType: { 整理: 'organize', 質問: 'ask', 主張: 'assert' },
  adviceLevel: { 初心者: 'beginner', 共通: 'common', 中級者: 'intermediate' },
  adviceStage: {
    初日: 'firstDay',
    中盤: 'midgame',
    朝: 'morning',
    最終日: 'finalDay',
    決選投票前: 'beforeRunoff',
    全期間: 'any',
  },
  difficulty: { 初級: 'easy', 中級: 'normal', 上級: 'hard' },
  playMode: { 対戦: 'battle', 練習: 'practice', 支援: 'assist', 記録係: 'recorder', 振り返り: 'review' },
  tableShape: { 円卓: 'round', 長机: 'long', コの字: 'ushape' },
  severity: { 確定: 'definite', 注意: 'caution' },
  factStatus: { 確認待ち: 'pending', 確定: 'confirmed' },
  cpuLineCategory: {
    朝の反応: 'morningReaction',
    処刑反応: 'executionReaction',
    勝敗: 'gameEnd',
    遺言: 'lastWords',
    役職CO: 'roleCo',
    結果報告: 'resultReport',
    投票宣言: 'voteDeclare',
    進行提案: 'proposeProgress',
    占い先希望: 'requestTarget',
    疑い: 'suspect',
    庇い: 'defend',
    同調: 'agree',
    質問: 'question',
    回答: 'answer',
    反論: 'object',
    真贋考察: 'truthAnalysis',
    ライン考察: 'lineAnalysis',
    内訳考察: 'breakdownAnalysis',
    まとめ: 'summarize',
    意見変更: 'changeOpinion',
    保留: 'hold',
    ユーザーへの反応: 'userReaction',
    '雑談・反応': 'chat',
    パワープレイ: 'powerPlay',
  },
  cpuSlot: { 対象: 'target', 対象2: 'target2', 対象3: 'target3', 数: 'count', 色: 'color', 役職: 'role' },
} as const satisfies {
  role: Record<string, Role>;
  adviceRole: Record<string, AdviceRole>;
  team: Record<string, 'village' | 'wolf'>;
  personality: Record<string, Personality>;
  gender: Record<string, Gender>;
  lineGender: Record<string, LineGender>;
  adviceType: Record<string, AdviceType>;
  adviceLevel: Record<string, AdviceLevel>;
  adviceStage: Record<string, AdviceStage>;
  difficulty: Record<string, Difficulty>;
  playMode: Record<string, PlayMode>;
  tableShape: Record<string, TableShape>;
  severity: Record<string, FindingSeverity>;
  factStatus: Record<string, Exclude<FactStatus, 'rejected'>>;
  cpuLineCategory: Record<string, CpuLineCategory>;
  cpuSlot: Record<string, CpuSlot>;
};

export type JaTable = keyof typeof JA;

/** 日本語の値をコードにする。知らない値は undefined。 */
export type CodeOf<T extends JaTable> = (typeof JA)[T][keyof (typeof JA)[T]];

export function codeOf<T extends JaTable>(table: T, ja: string): CodeOf<T> | undefined {
  const map: Readonly<Record<string, unknown>> = JA[table];
  return Object.hasOwn(map, ja) ? (map[ja] as CodeOf<T>) : undefined;
}

/** コードを日本語にする（表示用）。 */
export function jaOf<T extends JaTable>(table: T, code: string): string {
  const found = Object.entries(JA[table]).find(([, c]) => c === code);
  invariant(found, `${table} に ${code} の日本語がない`);
  return found[0];
}
