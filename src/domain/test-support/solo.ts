import cpuLines from '../../../content/cpu-lines.v2.json';
import type { CpuLinesContent } from '../content';
import { createCpuBrain, type CpuBrain, type CpuProfile } from '../cpu/brain';
import { apply, awaiting, startSolo, type SoloCommand, type SoloState } from '../gm/engine';
import { PERSONALITIES, type PlayerId, type Regulation, type Role } from '../types';
import { firstPlayers } from './builders';
import { testRng } from './rng';
import { SPEC_FEATURE_MULTIPLIERS, SPEC_HIDDEN_ROLE_WEIGHTS, specPersonality } from './rules';

/** 本物の CPU（CPU-13 の組み立て）でソロを1ゲーム動かす道具（GM-04・CPU-15）。 */
export interface SoloGameSetup {
  readonly regulation: Regulation;
  readonly seed: number;
  readonly yourRole?: Role;
  readonly rounds?: number;
}

export function soloGame(setup: SoloGameSetup): { state: SoloState; brain: CpuBrain; players: PlayerId[] } {
  const total = Object.values(setup.regulation.roles).reduce((a, b) => a + b, 0);
  const players = firstPlayers(total);
  const profiles: Record<PlayerId, CpuProfile> = {};
  players.slice(1).forEach((p, i) => {
    const personality = PERSONALITIES[(i + setup.seed) % 4]!;
    profiles[p] = {
      personality,
      params: specPersonality(personality),
      gender: (i + setup.seed) % 2 ? 'female' : 'male',
    };
  });
  const brain = createCpuBrain({
    profiles,
    sets: (cpuLines as CpuLinesContent).sets,
    view: { features: SPEC_FEATURE_MULTIPLIERS, hiddenRoleWeights: SPEC_HIDDEN_ROLE_WEIGHTS },
    nameOf: (p) => `${String(p)}`,
  });
  const state = startSolo({
    players,
    you: players[0]!,
    regulation: setup.regulation,
    seed: setup.seed,
    rng: testRng,
    rounds: setup.rounds ?? 3,
    ...(setup.yourRole ? { yourRole: setup.yourRole } : {}),
  });
  return { state, brain, players };
}

/** あなたの決まった動き（議論は「次へ」、投票と夜は候補の先頭）。 */
export function scriptedCommand(state: SoloState): SoloCommand | undefined {
  const w = awaiting(state);
  switch (w.kind) {
    case 'ended':
      return undefined;
    case 'auto':
      return { type: 'advance' };
    case 'talk':
      return { type: 'nextRound' };
    case 'vote':
      return { type: 'vote', target: w.candidates[0]! };
    case 'night':
      return { type: 'night', target: w.candidates[0]! };
  }
}

/** 最後まで進め、あなたの入力を記録する。 */
export function playSolo(
  state: SoloState,
  brain: CpuBrain,
  limit = 2000,
): { state: SoloState; commands: SoloCommand[] } {
  const commands: SoloCommand[] = [];
  let s = state;
  for (let i = 0; i < limit; i++) {
    const c = scriptedCommand(s);
    if (!c) return { state: s, commands };
    if (c.type !== 'advance') commands.push(c);
    s = apply(s, c, brain);
  }
  throw new Error('終わらない');
}
