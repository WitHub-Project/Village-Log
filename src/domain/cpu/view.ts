import type { Board } from '../board';
import type { Difficulty } from '../content';
import {
  buildTable,
  premisesOf,
  weighInference,
  type EnumerationTable,
  type WeighedInference,
  type WeightOptions,
} from '../inference';
import type { Knowledge, PlayerId, Regulation } from '../types';
import { lineExtras, profileOf } from './difficulty';

/**
 * CPU の見立て（仕様 6.4、設計 6.4・7.3。CPU-01）。列挙の表は全 CPU で共有し、
 * CPU ごとに変えるのは「自分だけが知る情報で捨てる組」と L_j だけにする。
 * 人狼の CPU は、本当の見立てと「仲間を知らない村人としての見立て」（話す内容はこちらに合わせる）の両方を持つ。
 */
export interface CpuView {
  readonly self: PlayerId;
  readonly knowledge: Knowledge;
  /** 本当の見立て（自分の知識すべてで）。 */
  readonly truth: WeighedInference;
  /** 表向きの見立て（人狼は仲間を知らない村人として。ほかは truth と同じ）。 */
  readonly cover: WeighedInference;
}

export interface ViewOptions extends Omit<WeightOptions, 'table' | 'useFeatures'> {
  /** 初級は特徴を使わず確定情報だけで推理する（仕様 6.6）。 */
  readonly difficulty?: Difficulty;
}

/** 人狼が村人として振る舞うときの知識（仲間を知らない）。 */
export function coverKnowledge(k: Knowledge): Knowledge {
  if (k.role !== 'werewolf' || k.self === undefined) return k;
  return { self: k.self, role: 'villager', privateResults: [] };
}

/** 1体の見立て。 */
export function cpuView(
  board: Board,
  regulation: Regulation,
  knowledge: Knowledge,
  opts: ViewOptions,
  table: EnumerationTable = buildTable(premisesOf(board), regulation),
): CpuView {
  const profile = profileOf(opts.difficulty);
  const weight: WeightOptions = { ...opts, table, useFeatures: profile.useFeatures };
  // 上級はライン分析で補う（怪しい人とラインがある人を怪しむ）
  const weigh = (k: Knowledge) => {
    const base = weighInference(board, k, regulation, weight);
    if (!profile.useLines) return base;
    return weighInference(board, k, regulation, { ...weight, extraLogMultipliers: lineExtras(board, base) });
  };
  const truth = weigh(knowledge);
  const coverK = coverKnowledge(knowledge);
  const cover = coverK === knowledge ? truth : weigh(coverK);
  return { self: knowledge.self!, knowledge, truth, cover };
}

/** 全 CPU の見立て（表を1回だけ作って共有する）。 */
export function cpuViews(
  board: Board,
  regulation: Regulation,
  knowledge: Readonly<Record<PlayerId, Knowledge>>,
  cpus: readonly PlayerId[],
  opts: ViewOptions,
  table: EnumerationTable = buildTable(premisesOf(board), regulation),
): Record<PlayerId, CpuView> {
  const out: Record<PlayerId, CpuView> = {};
  for (const p of cpus) {
    const k = knowledge[p];
    if (k === undefined) throw new Error(`知識のない CPU: ${p}`);
    out[p] = cpuView(board, regulation, k, opts, table);
  }
  return out;
}
