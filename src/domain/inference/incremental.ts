import type { Board } from '../board';
import type { Knowledge, Regulation } from '../types';
import { buildTable, refreshTable, type EnumerationTable, type Refresh } from './enumerate';
import { premisesOf } from './premises';
import { weighInference, type WeighedInference, type WeightOptions } from './weights';

/**
 * 推理の増分更新（設計 6.3。INF-06）。盤面が変わるたびに表を作り直さず、
 * 変わった条件だけを確かめ直す（CO と取り消しのときだけ作り直す）。特徴の変化は L_j の掛け直しだけで済む。
 */
export interface InferenceSession {
  readonly regulation: Regulation;
  readonly table: EnumerationTable;
  /** 最後の更新でどこまで作り直したか。 */
  readonly lastRefresh: Refresh;
}

export function startSession(board: Board, regulation: Regulation): InferenceSession {
  return { regulation, table: buildTable(premisesOf(board), regulation), lastRefresh: 'rebuilt' };
}

/** 新しい盤面に合わせて表を更新する。 */
export function advanceSession(session: InferenceSession, board: Board): InferenceSession {
  const { table, refresh } = refreshTable(session.table, premisesOf(board), session.regulation);
  return { ...session, table, lastRefresh: refresh };
}

/** 表を使って、ある人の知識で重み付きの推理をする。 */
export function inferWith(
  session: InferenceSession,
  board: Board,
  knowledge: Knowledge,
  opts: Omit<WeightOptions, 'table'>,
): WeighedInference {
  return weighInference(board, knowledge, session.regulation, { ...opts, table: session.table });
}
