import { invariant } from '../shared/assert';

/** 役職（付録A）。 */
export const ROLES = ['villager', 'seer', 'medium', 'knight', 'werewolf', 'madman'] as const;
export type Role = (typeof ROLES)[number];

/** 陣営。狂人は人狼陣営だが、勝敗の人数の数え方では人間として数える。 */
export type Team = 'village' | 'wolf';

/** CO の対象になる役職（村人陣営の能力者）。 */
export const CLAIMABLE_ROLES = ['seer', 'medium', 'knight'] as const;
export type ClaimableRole = (typeof CLAIMABLE_ROLES)[number];

/** 役職ごとの人数。 */
export type RoleCounts = Readonly<Record<Role, number>>;

export const ROLE_LABELS: Readonly<Record<Role, string>> = {
  villager: '村人',
  seer: '占い師',
  medium: '霊能者',
  knight: '騎士',
  werewolf: '人狼',
  madman: '狂人',
};

export function teamOf(role: Role): Team {
  return role === 'werewolf' || role === 'madman' ? 'wolf' : 'village';
}

/** 勝敗の判定で「人狼」として数えるか（狂人は人間として数える）。 */
export function isWolf(role: Role): boolean {
  return role === 'werewolf';
}

export function isClaimable(role: Role): role is ClaimableRole {
  return (CLAIMABLE_ROLES as readonly Role[]).includes(role);
}

export function roleCounts(partial: Partial<Record<Role, number>>): RoleCounts {
  const counts = { villager: 0, seer: 0, medium: 0, knight: 0, werewolf: 0, madman: 0, ...partial };
  for (const r of ROLES) invariant(Number.isInteger(counts[r]) && counts[r] >= 0, `役職数が不正: ${r}`);
  return counts;
}

export function totalPlayers(counts: RoleCounts): number {
  return ROLES.reduce((sum, r) => sum + counts[r], 0);
}

/** 役職の一覧から人数を数える。 */
export function countRoles(roles: Iterable<Role>): RoleCounts {
  const counts: Record<Role, number> = { villager: 0, seer: 0, medium: 0, knight: 0, werewolf: 0, madman: 0 };
  for (const r of roles) counts[r]++;
  return counts;
}

/** 人狼陣営（人狼＋狂人）の人数。騙れる人数の上限（C-02）。 */
export function wolfSideCount(counts: RoleCounts): number {
  return counts.werewolf + counts.madman;
}
