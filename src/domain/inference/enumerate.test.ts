import { describe, expect, it } from 'vitest';
import { boardOf, firstPlayers, P, regulationOf } from '../test-support/builders';
import { EMPTY_KNOWLEDGE, type Fact, type Knowledge, type Regulation } from '../types';
import { buildTable, evaluateTable, infer } from './enumerate';
import { oracleInfer } from './oracle';
import { premisesOf } from './premises';
import type { InferenceOptions, InferenceResult } from './types';

const { A, B, C, D, E, F, G } = P;

function expectSame(fast: InferenceResult, slow: InferenceResult) {
  expect(fast.count).toBe(slow.count);
  if (slow.count > 0) expect(fast.logWeight).toBeCloseTo(slow.logWeight, 9);
  else expect(fast.logWeight).toBe(-Infinity);
  for (const p of Object.keys(slow.wolf) as (keyof typeof slow.wolf)[]) {
    expect(fast.wolf[p]).toBeCloseTo(slow.wolf[p]!, 9);
    expect(fast.madman[p]).toBeCloseTo(slow.madman[p]!, 9);
  }
  expect(fast.claimTruth).toEqual(
    Object.fromEntries(
      Object.entries(slow.claimTruth).map(([r, m]) => [
        r,
        Object.fromEntries(Object.entries(m).map(([p, v]) => [p, expect.closeTo(v, 9)])),
      ]),
    ),
  );
}

function both(
  n: number,
  facts: Fact[],
  reg: Regulation,
  k: Knowledge = EMPTY_KNOWLEDGE,
  opts: InferenceOptions = {},
) {
  const board = boardOf(firstPlayers(n), facts);
  const fast = infer(board, k, reg, opts);
  expectSame(fast, oracleInfer(board, k, reg, opts));
  return fast;
}

const nine = regulationOf({ werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 });
const five = regulationOf({ werewolf: 1, madman: 1, seer: 1, villager: 2 });

describe('infer（高速な列挙）はオラクルと一致する', () => {
  it('情報なし', () => {
    expect(both(5, [], five).count).toBe(60);
    both(9, [], nine);
  });
  it('占い師の対抗 CO と結果', () => {
    both(
      5,
      [
        { kind: 'co', day: 1, by: A, role: 'seer' },
        { kind: 'co', day: 1, by: B, role: 'seer' },
        { kind: 'divine', day: 1, by: A, target: C, result: 'black' },
        { kind: 'divine', day: 1, by: B, target: A, result: 'white' },
      ],
      five,
    );
  });
  it('9人村: 占い2・霊能1・騎士1 の CO、処刑・襲撃・結果', () => {
    const facts: Fact[] = [
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'co', day: 1, by: B, role: 'seer' },
      { kind: 'divine', day: 1, by: A, target: C, result: 'white' },
      { kind: 'divine', day: 1, by: B, target: D, result: 'black' },
      { kind: 'execute', day: 1, target: D },
      { kind: 'attack', day: 2, target: E },
      { kind: 'co', day: 2, by: F, role: 'medium' },
      { kind: 'medium', day: 2, by: F, target: D, result: 'white' },
      { kind: 'guardClaim', day: 2, by: G, target: A },
    ];
    both(9, facts, nine);
    both(9, facts, { ...nine, villagersNeverLie: false });
  });
  it('知識（自分の役職・仲間・私的な結果）', () => {
    const facts: Fact[] = [{ kind: 'co', day: 1, by: A, role: 'seer' }];
    both(9, facts, nine, { self: C, role: 'villager', privateResults: [] });
    both(9, facts, nine, {
      self: A,
      role: 'seer',
      privateResults: [{ kind: 'divine', day: 1, by: A, target: D, result: 'black' }],
    });
    both(9, facts, nine, { self: B, role: 'werewolf', wolfMates: [E], privateResults: [] });
    both(9, facts, nine, { self: H(), role: 'madman', privateResults: [] });
    both(9, facts, nine, {
      self: B,
      role: 'knight',
      privateResults: [{ kind: 'guard', day: 1, by: B, target: A }],
    });
    both(9, facts, nine, { self: A, role: 'madman', privateResults: [] });
    both(9, facts, nine, { self: A, role: 'villager', privateResults: [] });
  });
  it('倍率（人狼だけ・人狼陣営）', () => {
    const facts: Fact[] = [
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'co', day: 1, by: B, role: 'seer' },
    ];
    const logMultipliers = { [A]: Math.log(1.5), [C]: Math.log(0.7), [D]: Math.log(1.3) * 3 };
    both(9, facts, nine, EMPTY_KNOWLEDGE, { logMultipliers });
    both(9, facts, nine, EMPTY_KNOWLEDGE, { logMultipliers, multiplierScope: 'wolfSide' });
    both(
      9,
      facts,
      nine,
      { self: C, role: 'madman', privateResults: [] },
      { logMultipliers, multiplierScope: 'wolfSide' },
    );
  });
  it('内訳が0件', () => {
    const r = both(
      5,
      [
        { kind: 'co', day: 1, by: A, role: 'seer' },
        { kind: 'co', day: 1, by: B, role: 'seer' },
        { kind: 'co', day: 1, by: C, role: 'seer' },
        { kind: 'co', day: 1, by: D, role: 'seer' },
      ],
      five,
    );
    expect(r.count).toBe(0);
  });
  it('同じ人が複数の役職を名乗る', () => {
    const facts: Fact[] = [
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'medium', day: 2, by: A, target: B, result: 'white' },
    ];
    both(9, facts, nine);
    both(9, facts, { ...nine, villagersNeverLie: false });
  });
});

describe('表の共有', () => {
  it('同じ表を別の知識で評価できる', () => {
    const board = boardOf(firstPlayers(9), [{ kind: 'co', day: 1, by: A, role: 'seer' }]);
    const table = buildTable(premisesOf(board), nine);
    const k: Knowledge = { self: D, role: 'villager', privateResults: [] };
    expectSame(evaluateTable(table, k), oracleInfer(board, k, nine));
    expectSame(evaluateTable(table, EMPTY_KNOWLEDGE), oracleInfer(board, EMPTY_KNOWLEDGE, nine));
  });
  it('15人村まで列挙できる', () => {
    const reg = regulationOf({ werewolf: 3, seer: 1, medium: 1, knight: 1, madman: 1, villager: 8 });
    const r = infer(boardOf(firstPlayers(15), []), EMPTY_KNOWLEDGE, reg);
    // 15! / (3! 8!)
    expect(r.count).toBe(5405400);
    expect(Object.values(r.wolf).reduce((s, x) => s + x, 0)).toBeCloseTo(3, 9);
  });
  it('16人以上と、人数の合わないレギュレーションは拒む', () => {
    const reg = regulationOf({ werewolf: 3, villager: 13 });
    expect(() => infer(boardOf(firstPlayers(15).concat([P.A]), []), EMPTY_KNOWLEDGE, reg)).toThrow();
    expect(() => infer(boardOf(firstPlayers(5), []), EMPTY_KNOWLEDGE, nine)).toThrow();
  });
});

function H() {
  return P.H;
}
