import { describe, expect, it } from 'vitest';
import cpuLines from '../../../content/cpu-lines.v2.json';
import type { CpuLinesContent } from '../content';
import { initialKnowledge } from '../gm/deal';
import { boardOf, firstPlayers, P, regulationOf } from '../test-support/builders';
import { SPEC_FEATURE_MULTIPLIERS as R, SPEC_HIDDEN_ROLE_WEIGHTS as HIDDEN } from '../test-support/rules';
import { situationIds, type SituationCase } from '../test-support/situations';
import type { ClaimableRole, Fact, PlayerId, Role } from '../types';
import { believedResults, believesClaim } from './belief';
import { cpuView } from './view';

const { A, B, C, D, E, F, G, H, I } = P;
const nine = regulationOf({ werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 });
const players = firstPlayers(9);
const roles: Record<PlayerId, Role> = {
  [A]: 'seer',
  [B]: 'medium',
  [C]: 'knight',
  [D]: 'werewolf',
  [E]: 'werewolf',
  [F]: 'madman',
  [G]: 'villager',
  [H]: 'villager',
  [I]: 'villager',
};
const known = initialKnowledge(players, roles);
const co = (by: PlayerId): Fact => ({ kind: 'co', day: 1, by, role: 'seer' });
const says = (by: PlayerId, target: PlayerId, result: 'white' | 'black'): Fact => ({
  kind: 'divine',
  day: 1,
  by,
  target,
  result,
});

function believes(
  self: PlayerId,
  giver: PlayerId,
  facts: Fact[],
  claimed?: ClaimableRole,
  vouched?: PlayerId,
) {
  const board = boardOf(players, [{ kind: 'phase', day: 2, phase: 'day' }, ...facts]);
  const view = cpuView(board, nine, known[self]!, {
    features: R,
    hiddenRoleWeights: HIDDEN,
    ...(vouched !== undefined ? { vouched } : {}),
  });
  const trusted = believedResults(view, board, claimed).some((r) => r.by === giver);
  expect(trusted).toBe(believesClaim(view, board, giver, 'seer', claimed));
  return trusted;
}

describe('だれの結果を信じて話すか（CPU-17）', () => {
  const rivals = [co(A), co(F), says(A, H, 'black'), says(F, I, 'black')];
  it('五分に見える2人は、どちらの結果も聞き入れる', () => {
    expect(believes(G, A, rivals)).toBe(true);
    expect(believes(G, F, rivals)).toBe(true);
  });
  it('五分でも、片方を本物だと言ったら、もう片方の結果は信じない。偽物だと分かれば別（CPU-17）', () => {
    expect(believes(G, A, rivals, undefined, A)).toBe(true);
    expect(believes(G, F, rivals, undefined, A)).toBe(false);
    const refuted: Fact[] = [
      ...rivals,
      { kind: 'execute', day: 1, target: H },
      { kind: 'co', day: 2, by: B, role: 'medium' },
      { kind: 'medium', day: 2, by: B, target: H, result: 'white' },
    ];
    expect(believes(G, F, refuted, undefined, A)).toBe(true);
  });
  it('占い師を名乗る人は、対抗の結果を信じない（これから名乗るときも。騙りでも）', () => {
    expect(believes(A, F, rivals)).toBe(false);
    expect(believes(A, A, rivals)).toBe(true);
    expect(believes(F, A, rivals)).toBe(false);
    expect(believes(D, A, rivals, 'seer')).toBe(false);
  });
  it('本物らしさに差がついたら、低いほうの結果は信じない', () => {
    const uneven = [co(A), co(F), says(A, H, 'white'), says(F, I, 'black')];
    expect(believes(G, A, uneven)).toBe(true);
    expect(believes(G, F, uneven)).toBe(false);
  });
  it('自分に黒を出した人の結果は信じない', () => {
    expect(believes(I, F, rivals)).toBe(false);
    expect(believes(I, A, rivals)).toBe(true);
  });
  it('名乗りを取り消した人の結果は信じない', () => {
    expect(believes(G, F, [...rivals, { kind: 'coWithdraw', day: 2, by: F }])).toBe(false);
  });
});

describe('偽物と見た人の結果を、事実のように話さない', () => {
  const sets = (cpuLines as CpuLinesContent).sets;
  const ids = (c: SituationCase) => situationIds(sets, c).map((x) => x.id);
  const facts = [co(A), co(F), says(A, B, 'white'), says(A, H, 'black'), says(F, I, 'black')];
  it('「黒の〇〇さん」と言うのは、その黒を信じている人だけ', () => {
    const vote = { category: 'voteDeclare' as const, target: I, voteFor: I };
    const ask = { category: 'question' as const, target: I };
    expect(ids({ self: G, facts, intent: vote })).toContain('L-049');
    expect(ids({ self: A, facts, intent: vote })).not.toContain('L-049');
    expect(ids({ self: G, facts, intent: ask })).toEqual(expect.arrayContaining(['L-133', 'L-152']));
    expect(ids({ self: A, facts, intent: ask })).not.toEqual(expect.arrayContaining(['L-133']));
    expect(ids({ self: A, facts, intent: ask })).not.toEqual(expect.arrayContaining(['L-152']));
    const sum = (self: PlayerId) =>
      situationIds(sets, { self, facts, intent: { category: 'summarize' } }).find((x) => x.id === 'L-186');
    expect(sum(A)).toMatchObject({ target: B, target2: H });
    expect(sum(F)).toBeUndefined();
  });
  it('占い師を名乗る人は、ほかの占い師のどれが本物かを迷わない。聞かれもしない', () => {
    const three = [co(A), co(F), co(D)];
    const talk = { category: 'truthAnalysis' as const };
    expect(ids({ self: G, facts: three, intent: talk })).toContain('L-203');
    for (const id of ['L-201', 'L-203', 'L-204', 'L-205', 'L-206', 'L-207'])
      expect(ids({ self: A, facts: three, intent: talk })).not.toContain(id);
    // 「わたしも〇〇さんを本物だと思う」とも言わない
    const cue = { speaker: H, act: 'truthAnalysis' as const, about: B };
    const settled = [co(B), says(B, H, 'white'), co(F), says(F, I, 'black')];
    expect(ids({ self: G, facts: settled, intent: { category: 'agree', target: H }, cue })).toContain(
      'L-104',
    );
    expect(ids({ self: F, facts: settled, intent: { category: 'agree', target: H }, cue })).not.toContain(
      'L-104',
    );
    expect(ids({ self: G, facts, intent: { category: 'question', target: H } })).toContain('L-127');
    expect(ids({ self: G, facts: three, intent: { category: 'question', target: A } })).not.toContain(
      'L-127',
    );
  });
});
