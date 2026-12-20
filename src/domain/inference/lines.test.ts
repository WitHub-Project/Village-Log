import { describe, expect, it } from 'vitest';
import { boardOf, firstPlayers, P } from '../test-support/builders';
import type { Fact, PlayerId, RelationType } from '../types';
import { lineBetween, pairWeights, topLines } from './lines';

const { A, B, C, D, E, F } = P;
const rel = (from: PlayerId, to: PlayerId, type: RelationType, day = 1): Fact => ({
  kind: 'relation',
  day,
  from,
  to,
  type,
});
const vote = (by: PlayerId, target: PlayerId, day = 1, runoff = false): Fact => ({
  kind: 'vote',
  day,
  by,
  target,
  runoff,
});

describe('ライン（仕様 5.5）', () => {
  it('辺の重みを2人ずつ合計する（庇い＋1・同調＋0.5・同じ投票先＋0.5・疑い−1。向きは問わない）', () => {
    const board = boardOf(firstPlayers(5), [
      rel(A, B, 'defend'),
      rel(B, A, 'agree'),
      rel(C, D, 'suspect'),
      rel(C, D, 'question'),
      vote(A, E),
      vote(B, E),
      vote(B, E, 1, true),
    ]);
    expect(pairWeights(board)).toEqual([
      { a: A, b: B, weight: 2 },
      { a: C, b: D, weight: -1 },
    ]);
    expect(lineBetween(pairWeights(board), B, A)).toBe(2);
    expect(lineBetween(pairWeights(board), A, E)).toBe(0);
  });
  it('同じ日の最後の投票だけを数える', () => {
    const board = boardOf(firstPlayers(4), [vote(A, C), vote(B, C), vote(B, D)]);
    expect(pairWeights(board)).toEqual([]);
  });
  it('上位3組（正の重みだけ、重い順、同点は盤面の並び）', () => {
    const board = boardOf(firstPlayers(6), [
      rel(A, B, 'defend'),
      rel(C, D, 'defend'),
      rel(D, C, 'defend'),
      rel(E, F, 'agree'),
      rel(A, F, 'agree'),
      rel(B, C, 'suspect'),
    ]);
    expect(topLines(board)).toEqual([
      { a: C, b: D, weight: 2 },
      { a: A, b: B, weight: 1 },
      { a: A, b: F, weight: 0.5 },
    ]);
    expect(topLines(board, undefined, { limit: 1 })).toHaveLength(1);
  });
  it('重みは設定で変えられる', () => {
    const board = boardOf(firstPlayers(3), [rel(A, B, 'suspect')]);
    expect(topLines(board, { defend: 1, agree: 0.5, sameVote: 0.5, suspect: 1 })).toEqual([
      { a: A, b: B, weight: 1 },
    ]);
  });
  it('死んだ人を外せる', () => {
    const board = boardOf(firstPlayers(4), [
      rel(A, B, 'defend'),
      rel(C, D, 'agree'),
      { kind: 'execute', day: 1, target: B },
    ]);
    expect(topLines(board).map((l) => l.a)).toEqual([A, C]);
    expect(topLines(board, undefined, { includeDead: false }).map((l) => l.a)).toEqual([C]);
  });
});
