import { activeCos, resultsBy } from '../../board';
import type { LineRoleFilter } from '../../content';
import type { ClaimableRole, PlayerId, Role } from '../../types';
import type { SituationInput, SituationMatch } from './types';

export const yes = (strength: number, extra: Omit<SituationMatch, 'strength'> = {}): SituationMatch => ({
  strength,
  ...extra,
});

export const selfOf = (s: SituationInput): PlayerId => s.view.self;
export const roleOf = (s: SituationInput): Role => s.view.knowledge.role ?? 'villager';

/** 自分が名乗っている役職（これから名乗るものを含む）。 */
export function claimedRole(s: SituationInput): ClaimableRole | undefined {
  if (s.intent.claimRole) return s.intent.claimRole;
  const co = activeCos(s.board).find((c) => c.by === s.view.self);
  return co && (co.role === 'seer' || co.role === 'medium' || co.role === 'knight') ? co.role : undefined;
}

/** 同じ役職を名乗る他の人。 */
export const rivals = (s: SituationInput, role: ClaimableRole): PlayerId[] =>
  activeCos(s.board, role)
    .map((c) => c.by)
    .filter((p) => p !== s.view.self);

/** ある人に出た占い結果（出した人つき）。 */
export const divinesOn = (s: SituationInput, target: PlayerId) =>
  s.board.results.filter((r) => r.kind === 'divine' && r.target === target);

/** 自分が出した結果（今回のものを除く）。 */
export const myResults = (s: SituationInput, kind: 'divine' | 'medium') =>
  resultsBy(s.board, s.view.self, kind).filter((r) => r.target !== s.intent.result?.target);

/** セリフの「使える役職」を満たすか（付録B.2）。 */
export function roleAllowed(
  filter: LineRoleFilter,
  trueRole: Role,
  claimed: ClaimableRole | undefined,
): boolean {
  if (filter.trueRoles && !filter.trueRoles.includes(trueRole)) return false;
  if (filter.actingAs) {
    if (claimed !== filter.actingAs) return false;
    if (filter.fakeOnly && trueRole === filter.actingAs) return false;
  }
  if (filter.notActingAs && claimed === filter.notActingAs) return false;
  return true;
}
