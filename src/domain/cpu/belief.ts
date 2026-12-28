import { activeCos, type Board, type ResultRecord } from '../board';
import type { ClaimableRole, PlayerId } from '../types';
import type { CpuView } from './view';

/** 本物らしさがいちばん高い人との差がこれ以内なら、どちらとも決めていないので結果を聞き入れる。 */
const UNDECIDED = 0.05;

/**
 * その人の結果を、この CPU は信じて話してよいか（CPU-17）。自分も同じ役職を名乗っていれば相手は偽物、
 * 自分に黒を出した人と、名乗りを取り消した人も偽物。ほかは本物らしさで決める。人狼は、仲間を知らない村人としての見立てで話す。
 */
export function believesClaim(
  view: CpuView,
  board: Board,
  giver: PlayerId,
  role: ClaimableRole,
  claimed?: ClaimableRole,
): boolean {
  const self = view.self;
  if (giver === self) return true;
  const cos = activeCos(board, role).map((c) => c.by);
  if (claimed === role || cos.includes(self)) return false;
  // 名乗りを取り消した人
  if (!cos.includes(giver) && board.cos.some((c) => c.by === giver && c.role === role)) return false;
  if (board.results.some((r) => r.by === giver && r.target === self && r.result === 'black')) return false;
  const truth = (view.knowledge.role === 'werewolf' ? view.cover : view.truth).claimTruth[role];
  const mine = truth[giver] ?? 0;
  // ほかの占い師を本物だと言ったなら、五分のうちはそちらの側に立つ
  const { vouched } = view;
  if (role === 'seer' && vouched !== undefined && vouched !== giver)
    if (mine - (truth[vouched] ?? 0) <= UNDECIDED) return false;
  return cos.every((p) => (truth[p] ?? 0) - mine <= UNDECIDED);
}

/** 出ている結果のうち、この CPU が信じて話してよいもの。 */
export const believedResults = (
  view: CpuView,
  board: Board,
  claimed?: ClaimableRole,
): readonly ResultRecord[] =>
  board.results.filter((r) =>
    believesClaim(view, board, r.by, r.kind === 'divine' ? 'seer' : 'medium', claimed),
  );
