import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { boardOf, firstPlayers, regulationOf } from '../test-support/builders';
import { ROLES, type Fact, type Knowledge, type PlayerId, type Regulation, type Role } from '../types';
import { infer } from './enumerate';
import { oracleInfer } from './oracle';
import type { InferenceOptions } from './types';

/**
 * INF-03: 素朴な全列挙（オラクル）と高速な列挙が、ランダムな盤面で一致することを確かめる（設計 12.1）。
 * 確率の差は 0.001 以下、内訳数は完全一致。内訳が0件のときも一致すること。
 */

interface Case {
  readonly n: number;
  readonly regulation: Regulation;
  readonly facts: Fact[];
  readonly knowledge: Knowledge;
  readonly options: InferenceOptions;
}

function regulationArb(n: number): fc.Arbitrary<Regulation> {
  const wolves = n <= 6 ? 1 : 2;
  return fc
    .record({
      seer: fc.integer({ min: 0, max: 1 }),
      medium: fc.integer({ min: 0, max: 1 }),
      knight: fc.integer({ min: 0, max: 1 }),
      madman: fc.integer({ min: 0, max: 1 }),
      neverLie: fc.boolean(),
    })
    .filter((r) => r.seer + r.medium + r.knight + r.madman + wolves <= n)
    .map((r) =>
      regulationOf(
        {
          werewolf: wolves,
          seer: r.seer,
          medium: r.medium,
          knight: r.knight,
          madman: r.madman,
          villager: n - wolves - r.seer - r.medium - r.knight - r.madman,
        },
        { villagersNeverLie: r.neverLie },
      ),
    );
}

function caseArb(n: number): fc.Arbitrary<Case> {
  const players = firstPlayers(n);
  const pid = fc.constantFrom(...players);
  const day = fc.integer({ min: 1, max: 3 });
  const color = fc.constantFrom<'white' | 'black'>('white', 'black');
  const fact: fc.Arbitrary<Fact> = fc.oneof(
    {
      weight: 4,
      arbitrary: fc.record({
        kind: fc.constant('co' as const),
        day,
        by: pid,
        role: fc.constantFrom<Role>('seer', 'medium', 'knight'),
      }),
    },
    {
      weight: 4,
      arbitrary: fc.record({
        kind: fc.constant('divine' as const),
        day,
        by: pid,
        target: pid,
        result: color,
      }),
    },
    {
      weight: 2,
      arbitrary: fc.record({
        kind: fc.constant('medium' as const),
        day,
        by: pid,
        target: pid,
        result: color,
      }),
    },
    {
      weight: 1,
      arbitrary: fc.record({ kind: fc.constant('guardClaim' as const), day, by: pid, target: pid }),
    },
    { weight: 1, arbitrary: fc.record({ kind: fc.constant('coWithdraw' as const), day, by: pid }) },
    {
      weight: 2,
      arbitrary: fc.record({
        kind: fc.constantFrom('execute' as const, 'attack' as const, 'suddenDeath' as const),
        day,
        target: pid,
      }),
    },
  );
  return regulationArb(n).chain((regulation) => {
    const present = ROLES.filter((r) => regulation.roles[r] > 0);
    const knowledge: fc.Arbitrary<Knowledge> = fc.oneof(
      fc.constant<Knowledge>({ privateResults: [] }),
      fc
        .record({
          self: pid,
          role: fc.constantFrom(...present),
          mates: fc.subarray(players, { maxLength: regulation.roles.werewolf - 1 }),
          results: fc.array(fc.record({ target: pid, result: color }), { maxLength: 2 }),
        })
        .map(({ self, role, mates, results }): Knowledge => ({
          self,
          role,
          ...(role === 'werewolf' ? { wolfMates: mates.filter((m: PlayerId) => m !== self) } : {}),
          privateResults:
            role === 'seer' || role === 'medium'
              ? results.map(
                  (r) => ({ kind: role === 'seer' ? 'divine' : 'medium', day: 1, by: self, ...r }) as const,
                )
              : [],
        })),
    );
    const options: fc.Arbitrary<InferenceOptions> = fc.record({
      logMultipliers: fc.dictionary(pid, fc.double({ min: -1.5, max: 1.5, noNaN: true }), { maxKeys: n }),
      multiplierScope: fc.constantFrom('wolves' as const, 'wolfSide' as const),
      hiddenRoleWeights: fc.record({
        seer: fc.double({ min: 0.01, max: 1, noNaN: true }),
        medium: fc.double({ min: 0.01, max: 1, noNaN: true }),
        knight: fc.double({ min: 0.01, max: 1, noNaN: true }),
      }),
    });
    return fc.record({
      n: fc.constant(n),
      regulation: fc.constant(regulation),
      facts: fc.array(fact, { maxLength: 7 }),
      knowledge,
      options,
    });
  });
}

function check(c: Case): void {
  const board = boardOf(firstPlayers(c.n), c.facts);
  const fast = infer(board, c.knowledge, c.regulation, c.options);
  const slow = oracleInfer(board, c.knowledge, c.regulation, c.options);
  expect(fast.count).toBe(slow.count);
  for (const p of board.players) {
    expect(Math.abs(fast.wolf[p]! - slow.wolf[p]!)).toBeLessThanOrEqual(0.001);
    expect(Math.abs(fast.madman[p]! - slow.madman[p]!)).toBeLessThanOrEqual(0.001);
  }
  for (const role of ['seer', 'medium', 'knight'] as const) {
    expect(Object.keys(fast.claimTruth[role]).sort()).toEqual(Object.keys(slow.claimTruth[role]).sort());
    for (const [p, v] of Object.entries(slow.claimTruth[role]))
      expect(Math.abs(fast.claimTruth[role][p as PlayerId]! - v)).toBeLessThanOrEqual(0.001);
  }
  if (slow.count > 0) expect(Math.abs(fast.logWeight - slow.logWeight)).toBeLessThanOrEqual(1e-6);
  else expect(fast.logWeight).toBe(-Infinity);
}

describe('高速な列挙とオラクルの一致（性質テスト）', () => {
  it('5人村 1,000ケース', async () => {
    await fc.assert(
      fc.property(caseArb(5), (c) => {
        check(c);
      }),
      { numRuns: 1000 },
    );
  });
  it('6人村 1,000ケース', async () => {
    await fc.assert(
      fc.property(caseArb(6), (c) => {
        check(c);
      }),
      { numRuns: 1000 },
    );
  });
  it('7人村 200ケース', async () => {
    await fc.assert(
      fc.property(caseArb(7), (c) => {
        check(c);
      }),
      { numRuns: 200 },
    );
  });
  it('8人村 100ケース', async () => {
    await fc.assert(
      fc.property(caseArb(8), (c) => {
        check(c);
      }),
      { numRuns: 100 },
    );
  }, 60_000);
  it('内訳が0件になるケースも含まれている', async () => {
    const zero = (await fc.sample(caseArb(5), { numRuns: 300, seed: 1 })).filter((c) => {
      const board = boardOf(firstPlayers(c.n), c.facts);
      return oracleInfer(board, c.knowledge, c.regulation).count === 0;
    });
    expect(zero.length).toBeGreaterThan(0);
    for (const c of zero) check(c);
  });
});
