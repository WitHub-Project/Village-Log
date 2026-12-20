import type { Board } from '../../board/board';
import type { AdviceStage, Situation } from '../../content';
import type { Finding } from '../../inference/contradictions';
import type { WeighedInference } from '../../inference/weights';
import type { Clock } from '../../rules/progress';
import type { Knowledge, PlayerId, Regulation, Role } from '../../types';

/** アドバイスの状況判定の入力（ADV-02。あなたの視点。秘匿情報はあなたが知っていることだけ）。 */
export interface AdviceInput {
  readonly clock: Clock;
  readonly board: Board;
  readonly regulation: Regulation;
  readonly you: PlayerId;
  /** あなたの本当の役職（あなたは自分の役職を知っている）。 */
  readonly role: Role;
  readonly knowledge: Knowledge;
  /** あなたが話してよい見立て（人狼は仲間を知らない村人としての見立て。buildAdviceInput で作る）。 */
  readonly inference: WeighedInference;
  /** 話してよい見立てから見た矛盾。 */
  readonly findings: readonly Finding[];
  readonly stages: readonly AdviceStage[];
}

/** 当てはまれば強さ（0〜1）、当てはまらなければ null。 */
export type AdviceJudge = (input: AdviceInput) => number | null;

export interface AdviceMatch {
  readonly situationId: string;
  readonly strength: number;
}

/** 状況 ID の系統（C 共通・V 村人・F 占い師・M 霊能者・K 騎士・W 人狼・X 狂人）。 */
export const ADVICE_SERIES = ['C', 'V', 'F', 'M', 'K', 'W', 'X'] as const;
export type AdviceSeries = (typeof ADVICE_SERIES)[number];

export const seriesOf = (s: Pick<Situation, 'id'>): AdviceSeries => s.id[0] as AdviceSeries;
