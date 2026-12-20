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

/** 見立てでの人狼度（自分の本当の見立て）。 */
export const wolfOf = (s: SituationInput, p: PlayerId): number => s.view.truth.result.wolf[p] ?? 0;

/** 名乗っている人（役職ごと。自分を含む）。 */
export const claimantsOf = (s: SituationInput, role: ClaimableRole): PlayerId[] =>
  activeCos(s.board, role).map((c) => c.by);

/** 生きている人（自分を除く）。 */
export const aliveOthers = (s: SituationInput): PlayerId[] =>
  s.board.players.filter((p) => p !== s.view.self && s.board.status[p]?.alive !== false);

/** 人狼度の高い順の生きている人（自分と人狼の仲間を除く）。 */
export function suspects(s: SituationInput): PlayerId[] {
  const mates = new Set(s.view.knowledge.wolfMates ?? []);
  const view = s.view.knowledge.role === 'werewolf' ? s.view.cover : s.view.truth;
  return aliveOthers(s)
    .filter((p) => !mates.has(p))
    .sort((a, b) => (view.result.wolf[b] ?? 0) - (view.result.wolf[a] ?? 0));
}

/** グレー（名乗っていない・結果が出ていない）の生きている人。 */
export function grays(s: SituationInput): PlayerId[] {
  const claimed = new Set(activeCos(s.board).map((c) => c.by));
  const judged = new Set(s.board.results.map((r) => r.target));
  return aliveOthers(s).filter((p) => !claimed.has(p) && !judged.has(p));
}

/** その日の宣言（最後のもの）。 */
export function declarationsToday(s: SituationInput): Map<PlayerId, PlayerId> {
  const out = new Map<PlayerId, PlayerId>();
  for (const d of s.board.declarations) if (d.day === s.board.day) out.set(d.by, d.target);
  return out;
}

/** 話すときに使う見立て（人狼は仲間を知らない村人としての見立て）。 */
export const seen = (s: SituationInput) =>
  s.view.knowledge.role === 'werewolf' ? s.view.cover : s.view.truth;

/** 見立ての根拠のうち、ある特徴（なければ undefined）。 */
export const evidenceOf = (s: SituationInput, p: PlayerId, feature: string) =>
  seen(s).players[p]?.evidence.find((e) => e.feature === feature);

/** 自分以外が今日向けた関係。 */
export const relationsToday = (s: SituationInput, type?: string) =>
  s.board.relations.filter((r) => r.day === s.board.day && (type === undefined || r.type === type));

/** 黒の結果が出ている人（死者を含む）。 */
export const blacks = (s: SituationInput): PlayerId[] => [
  ...new Set(s.board.results.filter((r) => r.result === 'black').map((r) => r.target)),
];
