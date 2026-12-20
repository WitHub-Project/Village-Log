import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { append, buildBoard, retract, type FactLog } from '../board';
import { boardOf, firstPlayers, P, regulationOf } from '../test-support/builders';
import { SPEC_FEATURE_MULTIPLIERS as R } from '../test-support/rules';
import { EMPTY_KNOWLEDGE, type Fact, type Knowledge, type RelationType } from '../types';
import { advanceSession, inferWith, startSession } from './incremental';
import { weighInference } from './weights';

const { A, B, C, D, E, F } = P;
const nine = regulationOf({ werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 });

describe('増分更新の作り直しの範囲', () => {
  const players = firstPlayers(9);
  const steps: [Fact, string][] = [
    [{ kind: 'co', day: 1, by: A, role: 'seer' }, 'rebuilt'],
    [{ kind: 'divine', day: 1, by: A, target: C, result: 'white' }, 'terms'],
    [{ kind: 'relation', day: 1, from: D, to: C, type: 'defend' }, 'none'],
    [{ kind: 'execute', day: 1, target: D }, 'wolves'],
    [{ kind: 'attack', day: 2, target: E }, 'wolves'],
    [{ kind: 'divine', day: 2, by: B, target: F, result: 'black' }, 'rebuilt'],
    [{ kind: 'co', day: 2, by: F, role: 'medium' }, 'rebuilt'],
    [{ kind: 'medium', day: 2, by: F, target: D, result: 'black' }, 'terms'],
  ];
  it('CO が増えたときだけ作り直し、結果は項、死は組 W だけを確かめ直す', () => {
    let facts: Fact[] = [];
    let session = startSession(boardOf(players, []), nine);
    for (const [fact, expected] of steps) {
      facts = [...facts, fact];
      session = advanceSession(session, boardOf(players, facts));
      expect(session.lastRefresh, fact.kind).toBe(expected);
    }
  });
  it('取り消しで CO 者が減ったら作り直す', () => {
    let log: FactLog = [];
    log = append(log, { kind: 'co', day: 1, by: A, role: 'seer' }, { at: 0 }).log;
    const co = append(log, { kind: 'co', day: 1, by: B, role: 'seer' }, { at: 1 });
    log = co.log;
    let session = startSession(buildBoard(players, log), nine);
    log = retract(log, co.entry.id, 2).log;
    session = advanceSession(session, buildBoard(players, log));
    expect(session.lastRefresh).toBe('rebuilt');
  });
});

describe('増分更新は全体の計算と一致する（性質テスト）', () => {
  const players = firstPlayers(9);
  const pid = fc.constantFrom(...players);
  const color = fc.constantFrom<'white' | 'black'>('white', 'black');
  const day = fc.integer({ min: 1, max: 3 });
  const fact: fc.Arbitrary<Fact> = fc.oneof(
    {
      weight: 2,
      arbitrary: fc.record({
        kind: fc.constant('co' as const),
        day,
        by: pid,
        role: fc.constantFrom('seer' as const, 'medium' as const, 'knight' as const),
      }),
    },
    {
      weight: 3,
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
      weight: 2,
      arbitrary: fc.record({
        kind: fc.constantFrom('execute' as const, 'attack' as const),
        day,
        target: pid,
      }),
    },
    {
      weight: 3,
      arbitrary: fc.record({
        kind: fc.constant('relation' as const),
        day,
        from: pid,
        to: pid,
        type: fc.constantFrom<RelationType>('suspect', 'defend', 'agree'),
      }),
    },
    {
      weight: 2,
      arbitrary: fc.record({
        kind: fc.constant('vote' as const),
        day,
        by: pid,
        target: pid,
        runoff: fc.constant(false),
      }),
    },
    { weight: 1, arbitrary: fc.record({ kind: fc.constant('coWithdraw' as const), day, by: pid }) },
  );
  it('事実を1件ずつ足していったとき、毎回の結果が全体の計算と一致する', async () => {
    await fc.assert(
      fc.property(
        fc.array(fact, { maxLength: 12 }),
        fc.boolean(),
        fc.option(fc.record({ self: pid, role: fc.constantFrom('villager' as const, 'seer' as const) }), {
          nil: undefined,
        }),
        (facts, neverLie, me) => {
          const reg = { ...nine, villagersNeverLie: neverLie };
          const k: Knowledge = me ? { ...me, privateResults: [] } : EMPTY_KNOWLEDGE;
          let session = startSession(boardOf(players, []), reg);
          for (let i = 1; i <= facts.length; i++) {
            const board = boardOf(players, facts.slice(0, i));
            session = advanceSession(session, board);
            const inc = inferWith(session, board, k, { features: R });
            const full = weighInference(board, k, reg, { features: R });
            expect(inc.result.count).toBe(full.result.count);
            for (const p of players) {
              expect(Math.abs(inc.result.wolf[p]! - full.result.wolf[p]!)).toBeLessThanOrEqual(1e-9);
              expect(Math.abs(inc.result.madman[p]! - full.result.madman[p]!)).toBeLessThanOrEqual(1e-9);
            }
          }
        },
      ),
      { numRuns: 150 },
    );
  }, 60_000);
});
