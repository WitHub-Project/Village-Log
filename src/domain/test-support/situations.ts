import type { CpuLineSet } from '../content';
import type { CpuIntent } from '../cpu/intent';
import { situationCandidates, type Cue, type SituationEvents } from '../cpu/situations';
import { cpuView } from '../cpu/view';
import { initialKnowledge } from '../gm/deal';
import type { Fact, Knowledge, PlayerId, Role } from '../types';
import { boardOf, firstPlayers, P, regulationOf } from './builders';
import { SPEC_FEATURE_MULTIPLIERS, SPEC_HIDDEN_ROLE_WEIGHTS } from './rules';

/** 状況判定のテスト用の9人村（A 占い師・B 霊能者・C 騎士・D E 人狼・F 狂人・G H I 村人）。 */
export const SIT = {
  regulation: regulationOf({ werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 }),
  players: firstPlayers(9),
  roles: {
    [P.A]: 'seer',
    [P.B]: 'medium',
    [P.C]: 'knight',
    [P.D]: 'werewolf',
    [P.E]: 'werewolf',
    [P.F]: 'madman',
    [P.G]: 'villager',
    [P.H]: 'villager',
    [P.I]: 'villager',
  } as Record<PlayerId, Role>,
};

export interface SituationCase {
  readonly self: PlayerId;
  readonly facts?: readonly Fact[];
  readonly intent: Omit<CpuIntent, 'self' | 'mustSpeak' | 'utterance'> &
    Partial<Pick<CpuIntent, 'utterance'>>;
  readonly events?: SituationEvents;
  readonly knowledge?: Partial<Knowledge>;
  readonly day?: number;
  readonly phase?: 'day' | 'morning' | 'vote' | 'runoff' | 'execution' | 'ended';
  readonly you?: PlayerId;
  readonly cue?: Cue;
}

/** 状況の候補（強い順）と、使った意図。 */
export function situationSetup(sets: readonly CpuLineSet[], c: SituationCase) {
  const known = initialKnowledge(SIT.players, SIT.roles);
  const board = boardOf(SIT.players, [
    { kind: 'phase', day: c.day ?? 2, phase: c.phase ?? 'day' },
    ...(c.facts ?? []),
  ]);
  const view = cpuView(
    board,
    SIT.regulation,
    { ...known[c.self]!, ...c.knowledge },
    {
      features: SPEC_FEATURE_MULTIPLIERS,
      hiddenRoleWeights: SPEC_HIDDEN_ROLE_WEIGHTS,
    },
  );
  const intent: CpuIntent = {
    self: c.self,
    mustSpeak: false,
    utterance: 'chat',
    ...c.intent,
  };
  const candidates = situationCandidates(
    {
      board,
      view,
      intent,
      events: c.events ?? {},
      ...(c.you !== undefined ? { you: c.you } : {}),
      ...(c.cue ? { cue: c.cue } : {}),
    },
    sets,
  );
  return { intent, candidates };
}

/** 状況の候補（強い順）のセット ID と一致の中身。 */
export function situationIds(sets: readonly CpuLineSet[], c: SituationCase) {
  return situationSetup(sets, c).candidates.map((x) => ({ id: x.set.id, fallback: x.fallback, ...x.match }));
}
