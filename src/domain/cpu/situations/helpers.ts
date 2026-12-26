import { activeCos, resultsBy } from '../../board';
import type { LineRoleFilter } from '../../content';
import type { ClaimableRole, Color, PlayerId, Role } from '../../types';
import { believedResults, believesClaim } from '../belief';
import { isQuietNow } from '../conversation';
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

/** この人の占い（霊能）の結果を、信じて話してよいか。 */
export const believes = (s: SituationInput, giver: PlayerId, role: ClaimableRole): boolean =>
  believesClaim(s.view, s.board, giver, role, claimedRole(s));

/** 出ている結果のうち、信じて話してよいもの（偽物と見た人の結果は、事実のように話さない）。 */
export const trusted = (s: SituationInput) => believedResults(s.view, s.board, claimedRole(s));

/** 役職を名乗っていて、「村人です」と言うと食い違う。 */
export const claiming = (s: SituationInput): boolean => claimedRole(s) !== undefined;

/** さっきから黙っている人（会話の流れがなければ、発言の少なさの特徴で見る）。 */
export function isQuiet(s: SituationInput, p: PlayerId): boolean {
  const c = s.events.conversation;
  if (!c) return evidenceOf(s, p, 'quiet') !== undefined;
  return isQuietNow(c, p, aliveOthers(s).length + 1);
}

/** 今日もう話したか（会話の流れがなければ、話したとみなす）。 */
export const spokeToday = (s: SituationInput, p: PlayerId): boolean =>
  s.events.conversation?.lastTalk.has(p) ?? true;

/** 自分の考え（だれが怪しいか・だれを信じるか・考察・投票先など）を言ったことがあるか。 */
export const hasOpined = (s: SituationInput, p: PlayerId): boolean =>
  s.events.conversation?.opined.has(p) === true ||
  s.board.relations.some((r) => r.from === p && (r.type === 'suspect' || r.type === 'defend'));

/** 質問されて、まだ答えていないか。 */
export function isPending(s: SituationInput, p: PlayerId): boolean {
  const c = s.events.conversation;
  if (c) return c.pending.has(p);
  return (
    relationsToday(s, 'question').some((r) => r.to === p) &&
    !relationsToday(s, 'answer').some((r) => r.from === p)
  );
}

/** 前の日に、宣言と違う人に投票したか（何日も前の話を蒸し返さない）。 */
export function changedVoteYesterday(s: SituationInput, p: PlayerId): boolean {
  const day = s.board.day - 1;
  const said = s.board.declarations.filter((d) => d.by === p && d.day === day).at(-1)?.target;
  const did = s.board.votes.find((v) => v.by === p && v.day === day && !v.runoff)?.target;
  return said !== undefined && did !== undefined && said !== did;
}

/** みんなの前で白が出ている（黒は出ていない）人。人狼は仲間でない人をみな白と知っているので、公開の結果で見る。 */
export const publiclyWhite = (s: SituationInput, p: PlayerId): boolean =>
  s.board.results.some((r) => r.target === p && r.result === 'white') &&
  !s.board.results.some((r) => r.target === p && r.result === 'black');

/** 霊能者の結果で分かった、処刑された人の色（名乗っている霊能者の結果だけ）。 */
export const publicMediumColor = (s: SituationInput, p: PlayerId): Color | undefined =>
  s.board.results.find((r) => r.kind === 'medium' && r.target === p)?.result;

/** 生きていて、今日の結果をまだ言っていない（自分以外の）占い師 CO。 */
export const waitingSeers = (s: SituationInput): PlayerId[] =>
  claimantsOf(s, 'seer').filter(
    (p) =>
      p !== s.view.self &&
      s.board.status[p]?.alive !== false &&
      !s.board.results.some((r) => r.by === p && r.day === s.board.day),
  );

/** 昨日処刑された人の霊能結果を、まだ待てるか（生きている霊能者 CO が自分のほかにいて、結果が出ていない）。 */
export const waitingMedium = (s: SituationInput): boolean => {
  const e = s.events.executed;
  return (
    e !== undefined &&
    publicMediumColor(s, e) === undefined &&
    claimantsOf(s, 'medium').some((p) => p !== s.view.self && s.board.status[p]?.alive !== false)
  );
};
