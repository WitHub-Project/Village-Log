import type { Regulation, Role } from '../../src/domain/types';
import { roleCounts } from '../../src/domain/types';

/** 自動対戦のプリセット（CNT-07 のレギュレーションのプリセットができたら、そちらを読む）。 */
function preset(
  id: string,
  roles: Partial<Record<Role, number>>,
  patch: Partial<Regulation> = {},
): Regulation {
  return {
    id,
    name: id,
    roles: roleCounts(roles),
    firstNightSeer: 'random-white',
    firstNightAttack: false,
    consecutiveGuard: false,
    villagersNeverLie: true,
    runoffTie: 'none',
    ...patch,
  };
}

export const SELFPLAY_PRESETS: Readonly<Record<number, Regulation>> = {
  5: preset('5人村', { werewolf: 1, seer: 1, madman: 1, villager: 2 }),
  7: preset('7人村', { werewolf: 1, seer: 1, knight: 1, madman: 1, villager: 3 }),
  9: preset('9人村', { werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 }),
  12: preset('12人村', { werewolf: 3, seer: 1, medium: 1, knight: 1, madman: 1, villager: 5 }),
};
