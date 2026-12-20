import { activeCos, alivePlayers, claimedRole, declarationsOn, isPeacefulMorning } from '../../board/board';
import { teamOf, type ClaimableRole, type PlayerId, type RelationType } from '../../types';
import type { AdviceInput } from './types';

/** アドバイスの状況判定の共通の道具（ADV-03〜05）。 */
export const day = (s: AdviceInput) => s.clock.day;
export const has = (s: AdviceInput, stage: AdviceInput['stages'][number]) => s.stages.includes(stage);
export const talking = (s: AdviceInput) =>
  ['morning', 'day', 'vote', 'runoff'].includes(s.clock.phase) && s.clock.day >= 1;
export const coCount = (s: AdviceInput, role: ClaimableRole) => activeCos(s.board, role).length;
export const claimants = (s: AdviceInput, role: ClaimableRole) => activeCos(s.board, role).map((c) => c.by);
export const myClaim = (s: AdviceInput) => claimedRole(s.board, s.you);
export const villageSide = (s: AdviceInput) => teamOf(s.role) === 'village' && s.role !== 'madman';
export const isAlive = (s: AdviceInput, p: PlayerId) => s.board.status[p]?.alive !== false;
export const others = (s: AdviceInput) => alivePlayers(s.board).filter((p) => p !== s.you);

export const relationsToday = (s: AdviceInput, type?: RelationType) =>
  s.board.relations.filter((r) => r.day === s.clock.day && (type === undefined || r.type === type));
export const suspectedToday = (s: AdviceInput, p: PlayerId) =>
  relationsToday(s, 'suspect').filter((r) => r.to === p).length;

/** その日の結果報告（公開）。 */
export const resultsToday = (s: AdviceInput, kind?: 'divine' | 'medium') =>
  s.board.results.filter((r) => r.day === s.clock.day && (kind === undefined || r.kind === kind));

/** あなたの結果のうち、まだ公開で報告していないもの。 */
export function unreported(s: AdviceInput, kind: 'divine' | 'medium') {
  return s.knowledge.privateResults.filter(
    (r): r is Extract<typeof r, { kind: 'divine' | 'medium' }> =>
      r.kind === kind &&
      !s.board.results.some((b) => b.by === s.you && b.kind === kind && b.target === r.target),
  );
}

/** あなたが白を出した（または白を知っている）人。 */
export const myWhites = (s: AdviceInput) =>
  s.knowledge.privateResults.filter((r) => r.kind === 'divine' && r.result === 'white').map((r) => r.target);

export const declaredToday = (s: AdviceInput, p: PlayerId) =>
  declarationsOn(s.board, s.clock.day).some((d) => d.by === p);

/** その日の投票宣言で、いちばん多く名指しされた人（同数なら全員）。 */
export function leadingTargets(s: AdviceInput): PlayerId[] {
  const counts = new Map<PlayerId, number>();
  for (const d of declarationsOn(s.board, s.clock.day)) counts.set(d.target, (counts.get(d.target) ?? 0) + 1);
  const max = Math.max(0, ...counts.values());
  return max === 0 ? [] : [...counts].filter(([, n]) => n === max).map(([p]) => p);
}

export const peacefulToday = (s: AdviceInput) => isPeacefulMorning(s.board, s.clock.day) === true;
export const attackedToday = (s: AdviceInput) =>
  s.board.deaths.some((d) => d.cause === 'attack' && d.day === s.clock.day);

export const mates = (s: AdviceInput) => s.knowledge.wolfMates ?? [];
export const findingIds = (s: AdviceInput) => new Set(s.findings.map((f) => f.id));
