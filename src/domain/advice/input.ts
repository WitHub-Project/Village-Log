import type { Board } from '../board/board';
import { coverKnowledge } from '../cpu/view';
import { detectContradictions, type ContradictionConfig } from '../inference/contradictions';
import { weighInference, type WeightOptions } from '../inference/weights';
import type { Clock } from '../rules/progress';
import type { Knowledge, PlayerId, Regulation } from '../types';
import type { AdviceInput } from './situations/types';
import { adviceStages } from './stage';

/**
 * アドバイスの入力を作る（ADV-07 の補い）。見立てと矛盾は「話してよい見立て」から作る。
 * 人狼は仲間を知らない村人としての見立て（CPU の cover と同じ。仕様 6.4）にし、仲間や本当の色を
 * 口にさせない。役職の状況（W02 など）は本当の知識（knowledge）で判定する。
 */
export interface AdviceInputSource {
  readonly clock: Clock;
  readonly board: Board;
  readonly regulation: Regulation;
  readonly you: PlayerId;
  /** あなたの本当の知識（役職・仲間・結果）。 */
  readonly knowledge: Knowledge;
  readonly weights: WeightOptions;
  readonly contradictions: ContradictionConfig;
}

export function buildAdviceInput(src: AdviceInputSource): AdviceInput {
  const speaking = coverKnowledge(src.knowledge);
  const inference = weighInference(src.board, speaking, src.regulation, src.weights);
  return {
    clock: src.clock,
    board: src.board,
    regulation: src.regulation,
    you: src.you,
    role: src.knowledge.role!,
    knowledge: src.knowledge,
    inference,
    findings: detectContradictions({
      board: src.board,
      regulation: src.regulation,
      config: src.contradictions,
      knowledge: speaking,
      inference: inference.base,
    }),
    stages: adviceStages({ clock: src.clock, board: src.board, regulation: src.regulation }),
  };
}
