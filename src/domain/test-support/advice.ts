import type { AdviceInput } from '../advice/situations/types';
import { adviceStages } from '../advice/stage';
import { boardOf } from './builders';
import { initialKnowledge } from '../gm/deal';
import { detectContradictions } from '../inference/contradictions';
import { weighInference } from '../inference/weights';
import type { Fact, Knowledge, Phase, PlayerId, Regulation, Role } from '../types';
import { firstPlayers, P, regulationOf } from './builders';
import { SPEC_CONTRADICTIONS, SPEC_FEATURE_MULTIPLIERS, SPEC_HIDDEN_ROLE_WEIGHTS } from './rules';

/** 9人村（A 占い師・B 霊能者・C 騎士・D E 人狼・F 狂人・G H I 村人）。 */
export const ADVICE_NINE = regulationOf({
  werewolf: 2,
  seer: 1,
  medium: 1,
  knight: 1,
  madman: 1,
  villager: 3,
});
export const ADVICE_ROLES: Readonly<Record<PlayerId, Role>> = {
  [P.A]: 'seer',
  [P.B]: 'medium',
  [P.C]: 'knight',
  [P.D]: 'werewolf',
  [P.E]: 'werewolf',
  [P.F]: 'madman',
  [P.G]: 'villager',
  [P.H]: 'villager',
  [P.I]: 'villager',
};

export interface AdviceCase {
  readonly you: PlayerId;
  readonly facts?: readonly Fact[];
  readonly day?: number;
  readonly phase?: Phase;
  readonly regulation?: Regulation;
  readonly knowledge?: Partial<Knowledge>;
}

/** 盤面と知識から、アドバイスの状況判定の入力を作る（テスト用）。 */
export function adviceInput(c: AdviceCase): AdviceInput {
  const players = firstPlayers(9);
  const day = c.day ?? 2;
  const phase = c.phase ?? 'day';
  const regulation = c.regulation ?? ADVICE_NINE;
  const board = boardOf(players, [{ kind: 'phase', day, phase }, ...(c.facts ?? [])]);
  const knowledge = { ...initialKnowledge(players, ADVICE_ROLES)[c.you]!, ...c.knowledge };
  const inference = weighInference(board, knowledge, regulation, {
    features: SPEC_FEATURE_MULTIPLIERS,
    hiddenRoleWeights: SPEC_HIDDEN_ROLE_WEIGHTS,
  });
  const clock = { day, phase };
  return {
    clock,
    board,
    regulation,
    you: c.you,
    role: ADVICE_ROLES[c.you]!,
    knowledge,
    inference,
    findings: detectContradictions({
      board,
      regulation,
      config: SPEC_CONTRADICTIONS,
      knowledge,
      inference: inference.base,
    }),
    stages: adviceStages({ clock, board, regulation }),
  };
}
