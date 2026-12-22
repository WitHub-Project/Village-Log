import cpuLines from '../../../content/cpu-lines.v2.json';
import type { CpuLinesContent } from '../content';
import { emptyMemory, type CpuSeat, type TalkInput, type TalkMemory } from '../cpu/talk';
import { initialKnowledge } from '../gm/deal';
import { PERSONALITIES, type Fact, type Knowledge, type PlayerId, type Role } from '../types';
import { boardOf, firstPlayers, regulationOf } from './builders';
import { testRng } from './rng';
import { SPEC_FEATURE_MULTIPLIERS, SPEC_HIDDEN_ROLE_WEIGHTS, specPersonality } from './rules';

/** 議論のテスト用の9人村（席0があなた＝村人、ほかは CPU）。 */
export const TALK_ROLES: readonly Role[] = [
  'villager',
  'seer',
  'medium',
  'knight',
  'werewolf',
  'werewolf',
  'madman',
  'villager',
  'villager',
];
export const talkSets = (cpuLines as CpuLinesContent).sets;
export const talkRegulation = regulationOf({
  werewolf: 2,
  seer: 1,
  medium: 1,
  knight: 1,
  madman: 1,
  villager: 3,
});

export function talkInput(
  facts: readonly Fact[],
  opts: {
    seed?: number;
    round?: number;
    lastRound?: boolean;
    memory?: TalkMemory;
    knowledge?: Record<PlayerId, Partial<Knowledge>>;
    fakeAs?: Record<PlayerId, 'seer' | null>;
  } = {},
): TalkInput & { players: PlayerId[] } {
  const players = firstPlayers(9);
  const roles = Object.fromEntries(players.map((p, i) => [p, TALK_ROLES[i]!])) as Record<PlayerId, Role>;
  const known = initialKnowledge(players, roles);
  const cpus: CpuSeat[] = players.slice(1).map((id, i) => ({
    id,
    personality: PERSONALITIES[i % 4]!,
    params: specPersonality(PERSONALITIES[i % 4]!),
    gender: i % 2 ? 'female' : 'male',
    knowledge: { ...known[id]!, ...opts.knowledge?.[id] },
    ...(opts.fakeAs?.[id] !== undefined ? { fakeAs: opts.fakeAs[id] } : {}),
  }));
  const seed = opts.seed ?? 1;
  return {
    players,
    board: boardOf(players, facts),
    regulation: talkRegulation,
    cpus,
    round: opts.round ?? 1,
    ...(opts.lastRound ? { lastRound: true } : {}),
    memory: opts.memory ?? emptyMemory(1),
    sets: talkSets,
    view: { features: SPEC_FEATURE_MULTIPLIERS, hiddenRoleWeights: SPEC_HIDDEN_ROLE_WEIGHTS },
    you: players[0]!,
    rng: testRng(seed),
    rngOf: (p) => testRng(seed * 1000 + players.indexOf(p)),
    nameOf: (p) => `名${String(p)}`,
  };
}
