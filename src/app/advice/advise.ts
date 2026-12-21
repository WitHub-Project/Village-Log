import { buildAdviceInput, selectAdvices, type UserLevel } from '@domain/advice';
import { buildBoard } from '@domain/board/board';
import type { FactLog } from '@domain/board/log';
import type { AdvicesContent, RulesContent } from '@domain/content';
import { referenceRank } from '@domain/ports/fakes';
import type { Knowledge, Phase, PlayerId, Regulation } from '@domain/types';

/**
 * 発言アドバイスを出す（ADV-08。設計 7.2）。あなたの知識と公開の事実だけから、定型文を3件まで選ぶ。
 * 順位づけは ai-core がつながるまで domain の参照実装（referenceRank。ADR 0010）。
 */
export interface AdviceSource {
  readonly players: readonly PlayerId[];
  readonly names: Readonly<Record<PlayerId, string>>;
  readonly you: PlayerId;
  readonly day: number;
  readonly phase: Phase;
  readonly log: FactLog;
  readonly regulation: Regulation;
  readonly knowledge: Knowledge;
  readonly rules: Pick<
    RulesContent,
    'features' | 'hiddenRoleWeights' | 'contradictions' | 'adviceWeights' | 'recentWindowMs'
  >;
  readonly advices: AdvicesContent;
  readonly level: UserLevel;
  readonly now: number;
  readonly seed: number;
  readonly shown?: readonly { readonly adviceId: string; readonly at: number }[];
}

export interface ShownAdvice {
  readonly id: string;
  /** 聞く・整理する・主張する。 */
  readonly type: 'organize' | 'ask' | 'assert';
  readonly text: string;
}

export const ADVICE_TYPE_LABELS = { ask: '聞く', organize: '整理する', assert: '主張する' } as const;

export function adviseNow(src: AdviceSource): ShownAdvice[] {
  const board = buildBoard(src.players, src.log);
  const input = buildAdviceInput({
    clock: { day: src.day, phase: src.phase },
    board,
    regulation: src.regulation,
    you: src.you,
    knowledge: src.knowledge,
    weights: { features: src.rules.features, hiddenRoleWeights: src.rules.hiddenRoleWeights },
    contradictions: src.rules.contradictions,
  });
  return selectAdvices(src.advices, {
    input,
    nameOf: (p) => src.names[p] ?? String(p),
    level: src.level,
    now: src.now,
    ...(src.shown ? { shown: src.shown } : {}),
    rank: referenceRank,
    seed: src.seed,
    weights: src.rules.adviceWeights,
    recentMs: src.rules.recentWindowMs,
  }).map((a) => ({ id: a.advice.id, type: a.type, text: a.text }));
}
