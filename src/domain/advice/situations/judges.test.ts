import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { adviceInput, ADVICE_ROLES, type AdviceCase } from '../../test-support/advice';
import { P } from '../../test-support/builders';
import type { Color, Fact, PlayerId, PrivateResult, RelationType, Role } from '../../types';
import { ADVICE_JUDGES, adviceSituationCoverage } from './registry';

const { A, B, C, D, E, F, G, H, I } = P;
const co = (by: PlayerId, role: Role, day = 1): Fact => ({ kind: 'co', day, by, role });
const div = (by: PlayerId, target: PlayerId, result: Color, day = 1) =>
  ({ kind: 'divine', day, by, target, result }) as const;
const med = (by: PlayerId, target: PlayerId, result: Color, day = 2) =>
  ({ kind: 'medium', day, by, target, result }) as const;
const rel = (from: PlayerId, to: PlayerId, type: RelationType, day = 2): Fact => ({
  kind: 'relation',
  day,
  from,
  to,
  type,
});
const talk = (by: PlayerId, n: number, day = 2): Fact[] =>
  Array.from({ length: n }, () => ({ kind: 'talk', day, by, mentions: [] }));
const vd = (by: PlayerId, target: PlayerId, day = 2): Fact => ({ kind: 'voteDeclare', day, by, target });
const die = (kind: 'execute' | 'attack', target: PlayerId, day: number): Fact => ({ kind, day, target });
const known = (...privateResults: PrivateResult[]) => ({
  privateResults,
});

/** 状況ごとに、当てはまる場面と当てはまらない場面（付録B.1 の判定の意図）。 */
const CASES: Record<string, { yes: AdviceCase; no: AdviceCase }> = {
  C01: { yes: { you: G, day: 1 }, no: { you: G, day: 2 } },
  C02: { yes: { you: G, facts: [co(A, 'seer')] }, no: { you: G } },
  C03: { yes: { you: G, facts: [co(A, 'seer'), co(F, 'seer')] }, no: { you: G, facts: [co(A, 'seer')] } },
  C04: {
    yes: { you: G, facts: [co(A, 'seer'), co(F, 'seer'), co(D, 'seer')] },
    no: { you: G, facts: [co(A, 'seer'), co(F, 'seer')] },
  },
  C05: {
    yes: { you: G, facts: [co(B, 'medium'), co(E, 'medium')] },
    no: { you: G, facts: [co(B, 'medium')] },
  },
  C06: { yes: { you: G, facts: [rel(D, G, 'suspect')] }, no: { you: D, facts: [rel(G, D, 'suspect')] } },
  C07: {
    yes: { you: G, facts: [A, B, C, D, E, F, G, H].flatMap((p) => talk(p, 4)) },
    no: { you: G, facts: [A, B, C, D, E, F, G, H, I].flatMap((p) => talk(p, 4)) },
  },
  C08: { yes: { you: G, phase: 'vote' }, no: { you: G, phase: 'vote', facts: [vd(G, D)] } },
  C09: { yes: { you: G, phase: 'runoff' }, no: { you: G } },
  C10: {
    yes: {
      you: G,
      day: 3,
      facts: [die('execute', H, 1), die('attack', B, 2), die('execute', I, 2), die('attack', C, 3)],
    },
    no: { you: G, day: 3 },
  },
  C11: {
    yes: { you: G, facts: [co(A, 'seer'), { ...div(A, D, 'black'), day: 2 }] },
    no: { you: G, facts: [co(A, 'seer'), { ...div(A, D, 'white'), day: 2 }] },
  },
  C12: { yes: { you: G, facts: [co(A, 'seer'), { ...div(A, G, 'white'), day: 2 }] }, no: { you: G } },
  C13: {
    yes: { you: H, facts: [co(A, 'seer'), div(A, G, 'white'), rel(A, G, 'suspect')] },
    no: { you: H, facts: [co(A, 'seer'), div(A, G, 'white'), rel(A, D, 'suspect')] },
  },
  C14: {
    yes: { you: H, facts: [vd(G, D), { kind: 'vote', day: 2, by: G, target: I, runoff: false }] },
    no: { you: H, facts: [vd(G, D), { kind: 'vote', day: 2, by: G, target: D, runoff: false }] },
  },
  C15: {
    yes: { you: G, phase: 'morning', facts: [die('attack', B, 2)] },
    no: { you: G, phase: 'day', facts: [die('attack', B, 2)] },
  },
  C16: { yes: { you: G, phase: 'morning' }, no: { you: G, phase: 'morning', facts: [die('attack', B, 2)] } },
  C17: {
    yes: { you: G, facts: [rel(D, E, 'defend'), rel(E, D, 'defend')] },
    no: { you: G, facts: [rel(D, E, 'defend')] },
  },
  C18: {
    yes: { you: G, facts: [rel(H, D, 'suspect'), rel(H, D, 'defend')] },
    no: { you: G, facts: [rel(H, D, 'suspect'), rel(H, D, 'suspect')] },
  },
  C19: { yes: { you: G }, no: { you: G, facts: [co(A, 'seer'), { ...div(A, D, 'black'), day: 2 }] } },
  C20: { yes: { you: G, day: 1 }, no: { you: G, day: 1, facts: [rel(A, D, 'suspect', 1)] } },
  C21: {
    yes: { you: G, facts: [co(A, 'seer'), co(F, 'seer'), co(D, 'seer')] },
    no: { you: G, facts: [co(A, 'seer'), co(F, 'seer')] },
  },
  C22: {
    yes: {
      you: G,
      facts: [co(A, 'seer'), div(A, H, 'black'), die('execute', H, 1), co(B, 'medium'), med(B, H, 'white')],
    },
    no: {
      you: G,
      facts: [co(A, 'seer'), div(A, H, 'black'), die('execute', H, 1), co(B, 'medium'), med(B, H, 'black')],
    },
  },
  C23: { yes: { you: G, day: 3 }, no: { you: G, day: 2 } },
  C24: {
    yes: {
      you: G,
      facts: [
        ...[A, B, C].flatMap((p) => [rel(p, D, 'suspect'), rel(p, E, 'suspect')]),
        rel(D, A, 'object'),
        rel(E, B, 'object'),
      ],
    },
    no: { you: G, facts: [A, B, C].flatMap((p) => [rel(p, D, 'suspect'), rel(p, E, 'suspect')]) },
  },
  C25: { yes: { you: G, facts: [rel(A, D, 'suspect')] }, no: { you: G, facts: [rel(A, G, 'suspect')] } },
  C26: {
    yes: { you: G, phase: 'vote', facts: [vd(A, G), vd(B, G), vd(C, D)] },
    no: { you: G, phase: 'vote', facts: [vd(A, D), vd(B, D), vd(C, G)] },
  },
  C27: {
    yes: { you: G, facts: [co(A, 'seer', 2), rel(A, G, 'question')] },
    no: { you: G, facts: [rel(A, G, 'question')] },
  },
  C28: { yes: { you: G, facts: [rel(A, G, 'question')] }, no: { you: G, facts: [rel(A, H, 'question')] } },
  C29: { yes: { you: G }, no: { you: G, day: 1 } },
  C30: { yes: { you: G, facts: [{ kind: 'guardClaim', day: 2, by: C, target: A }] }, no: { you: G } },
  C31: { yes: { you: G, day: 1 }, no: { you: G, day: 1, facts: [co(A, 'seer')] } },

  V01: { yes: { you: G, day: 1 }, no: { you: G } },
  V02: { yes: { you: G, facts: [co(A, 'seer'), co(F, 'seer')] }, no: { you: G, facts: [co(A, 'seer')] } },
  V03: { yes: { you: G, facts: [co(A, 'seer')] }, no: { you: G, day: 3, facts: [co(A, 'seer')] } },
  V04: { yes: { you: G, facts: [co(A, 'seer')] }, no: { you: G } },
  V05: {
    yes: { you: G, facts: [co(F, 'seer'), div(F, G, 'black')] },
    no: { you: D, facts: [co(F, 'seer'), div(F, D, 'black')] },
  },
  V06: {
    yes: { you: G, day: 3, facts: [co(A, 'seer'), co(F, 'seer')] },
    no: { you: G, facts: [co(A, 'seer'), co(F, 'seer')] },
  },

  F01: { yes: { you: A }, no: { you: A, facts: [co(A, 'seer')] } },
  F02: {
    yes: { you: A, knowledge: known(div(A, G, 'white')) },
    no: { you: A, knowledge: known(div(A, G, 'white')), facts: [co(A, 'seer'), div(A, G, 'white')] },
  },
  F03: {
    yes: { you: A, knowledge: known(div(A, D, 'black')) },
    no: { you: A, knowledge: known(div(A, G, 'white')) },
  },
  F04: { yes: { you: A, facts: [co(A, 'seer'), co(F, 'seer')] }, no: { you: A, facts: [co(A, 'seer')] } },
  F05: {
    yes: { you: A, knowledge: known(div(A, G, 'white')), facts: [rel(D, G, 'suspect')] },
    no: { you: A, knowledge: known(div(A, G, 'white')), facts: [rel(D, H, 'suspect')] },
  },
  F06: { yes: { you: A, facts: [co(A, 'seer')] }, no: { you: A, day: 1, facts: [co(A, 'seer')] } },
  F07: {
    yes: { you: A, knowledge: known(div(A, G, 'white')), facts: [co(F, 'seer'), div(F, G, 'black')] },
    no: { you: A, knowledge: known(div(A, G, 'white')), facts: [co(F, 'seer'), div(F, H, 'black')] },
  },

  M01: { yes: { you: B }, no: { you: B, facts: [co(B, 'medium')] } },
  M02: { yes: { you: B, knowledge: known(med(B, H, 'white')) }, no: { you: B } },
  M03: {
    yes: { you: B, knowledge: known(med(B, D, 'black')) },
    no: { you: B, knowledge: known(med(B, H, 'white')) },
  },
  M04: {
    yes: { you: B, facts: [co(B, 'medium'), co(E, 'medium')] },
    no: { you: B, facts: [co(B, 'medium')] },
  },

  K01: { yes: { you: C }, no: { you: C, facts: [co(C, 'knight')] } },
  K02: {
    yes: { you: C, phase: 'morning', knowledge: known({ kind: 'guard', day: 2, by: C, target: A }) },
    no: {
      you: C,
      phase: 'morning',
      knowledge: known({ kind: 'guard', day: 2, by: C, target: A }),
      facts: [die('attack', B, 2)],
    },
  },
  K03: {
    yes: { you: C, facts: [rel(D, C, 'suspect'), rel(E, C, 'suspect')] },
    no: { you: C, facts: [rel(D, C, 'suspect')] },
  },
  K04: { yes: { you: C, facts: [co(A, 'seer'), co(F, 'seer')] }, no: { you: C, facts: [co(A, 'seer')] } },

  W01: { yes: { you: D, day: 1 }, no: { you: D } },
  W02: { yes: { you: D, facts: [rel(A, E, 'suspect')] }, no: { you: D, facts: [rel(A, G, 'suspect')] } },
  W03: {
    yes: { you: D, facts: [co(A, 'seer'), div(A, E, 'black')] },
    no: { you: D, facts: [co(A, 'seer'), div(A, G, 'black')] },
  },
  W04: {
    yes: { you: D, facts: [co(A, 'seer'), div(A, D, 'black')] },
    no: { you: D, facts: [co(A, 'seer')] },
  },
  W05: { yes: { you: D, facts: [rel(G, D, 'suspect')] }, no: { you: D, facts: [rel(G, H, 'suspect')] } },
  W06: { yes: { you: D, facts: [co(A, 'seer')] }, no: { you: D, facts: [co(A, 'seer'), co(F, 'seer')] } },
  W07: { yes: { you: D, facts: [co(D, 'seer')] }, no: { you: D } },
  W08: { yes: { you: D, phase: 'vote' }, no: { you: D } },
  W09: { yes: { you: D, day: 3 }, no: { you: D } },
  W10: { yes: { you: D, facts: [co(A, 'seer')] }, no: { you: D, facts: [co(D, 'seer')] } },

  X01: { yes: { you: F }, no: { you: F, day: 3 } },
  X02: { yes: { you: F, facts: [co(F, 'seer')] }, no: { you: F } },
  X03: { yes: { you: F }, no: { you: F, phase: 'night' } },
  X04: { yes: { you: F, day: 3 }, no: { you: F } },
  X05: { yes: { you: F, facts: [co(A, 'seer')] }, no: { you: F } },
};

/** ほかの役職の人（役職の系統の判定は、あなたの役職でなければ当てはまらない）。 */
const OTHER_ROLE: Partial<Record<string, PlayerId>> = { V: A, F: G, M: G, K: G, W: G, X: G };

describe('アドバイスの状況判定（ADV-03〜05）', () => {
  it('67状況すべてが登録済みで、どれにも場面がある', () => {
    expect(
      adviceSituationCoverage(Object.keys(CASES).map((id) => ({ id }))).every(
        (r) => r.unregistered.length === 0,
      ),
    ).toBe(true);
    expect(Object.keys(CASES)).toHaveLength(67);
    expect(Object.keys(ADVICE_JUDGES).sort()).toEqual(Object.keys(CASES).sort());
  });

  for (const [id, c] of Object.entries(CASES))
    it(`${id}: 当てはまる場面と当てはまらない場面`, () => {
      const judge = ADVICE_JUDGES[id]!;
      const yes = judge(adviceInput(c.yes));
      expect(yes, '当てはまる場面').not.toBeNull();
      expect(yes).toBeGreaterThan(0);
      expect(yes).toBeLessThanOrEqual(1);
      expect(judge(adviceInput(c.no)), '当てはまらない場面').toBeNull();
      const other = OTHER_ROLE[id[0]!];
      if (other !== undefined && id !== 'V05')
        expect(
          judge(adviceInput({ ...c.yes, you: other })),
          `${ADVICE_ROLES[other]} には当てはまらない`,
        ).toBeNull();
    });

  it('どんな盤面でも、強さは null か 0〜1（例外を出さない）', async () => {
    const players = [A, B, C, D, E, F, G, H, I];
    const who = fc.constantFrom(...players);
    const fact = fc.oneof(
      fc.record({
        kind: fc.constant('co'),
        day: fc.integer({ min: 1, max: 3 }),
        by: who,
        role: fc.constantFrom('seer', 'medium', 'knight'),
      }),
      fc.record({
        kind: fc.constantFrom('divine', 'medium'),
        day: fc.integer({ min: 1, max: 3 }),
        by: who,
        target: who,
        result: fc.constantFrom('white', 'black'),
      }),
      fc.record({
        kind: fc.constant('relation'),
        day: fc.integer({ min: 1, max: 3 }),
        from: who,
        to: who,
        type: fc.constantFrom('suspect', 'defend', 'agree', 'object', 'question', 'answer'),
      }),
      fc.record({
        kind: fc.constant('voteDeclare'),
        day: fc.integer({ min: 1, max: 3 }),
        by: who,
        target: who,
      }),
      fc.record({
        kind: fc.constantFrom('execute', 'attack'),
        day: fc.integer({ min: 1, max: 3 }),
        target: who,
      }),
    ) as fc.Arbitrary<Fact>;
    await fc.assert(
      fc.property(
        who,
        fc.array(fact, { maxLength: 25 }),
        fc.integer({ min: 1, max: 4 }),
        fc.constantFrom('morning', 'day', 'vote', 'runoff', 'night'),
        (you, facts, day, phase) => {
          const input = adviceInput({ you, facts, day, phase });
          for (const [id, judge] of Object.entries(ADVICE_JUDGES)) {
            const v = judge(input);
            if (v !== null && !(v > 0 && v <= 1)) throw new Error(`${id}: ${v}`);
          }
        },
      ),
      { numRuns: 150 },
    );
  });
});
