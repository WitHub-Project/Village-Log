import cpuLines from '../../../content/cpu-lines.v2.json';
import type { CpuLinesContent } from '../content';
import type { CpuSeat, RoundInput } from '../cpu/round';
import { initialKnowledge } from '../gm/deal';
import { PERSONALITIES, type Fact, type Knowledge, type PlayerId, type Role } from '../types';
import { boardOf, firstPlayers, regulationOf } from './builders';
import { testRng } from './rng';
import { SPEC_FEATURE_MULTIPLIERS, SPEC_HIDDEN_ROLE_WEIGHTS, specPersonality } from './rules';

/** ラウンドのテスト用の9人村（席0があなた＝村人、ほかは CPU）。 */
export const ROUND_ROLES: readonly Role[] = [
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
export const roundSets = (cpuLines as CpuLinesContent).sets;
export const roundRegulation = regulationOf({
  werewolf: 2,
  seer: 1,
  medium: 1,
  knight: 1,
  madman: 1,
  villager: 3,
});

export function roundInput(
  facts: readonly Fact[],
  opts: {
    seed?: number;
    round?: number;
    lastRound?: boolean;
    knowledge?: Record<PlayerId, Partial<Knowledge>>;
    fakeAs?: Record<PlayerId, 'seer' | null>;
  } = {},
): RoundInput & { players: PlayerId[] } {
  const players = firstPlayers(9);
  const roles = Object.fromEntries(players.map((p, i) => [p, ROUND_ROLES[i]!])) as Record<PlayerId, Role>;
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
    regulation: roundRegulation,
    cpus,
    seats: players,
    round: opts.round ?? 1,
    ...(opts.lastRound ? { lastRound: true } : {}),
    sets: roundSets,
    view: { features: SPEC_FEATURE_MULTIPLIERS, hiddenRoleWeights: SPEC_HIDDEN_ROLE_WEIGHTS },
    you: players[0]!,
    rngOf: (p) => testRng(seed * 1000 + players.indexOf(p)),
    nameOf: (p) => `名${String(p)}`,
  };
}
