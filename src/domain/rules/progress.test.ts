import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { P, regulationOf } from '../test-support/builders';
import { testRng } from '../test-support/rng';
import { PHASES, type Phase } from '../types';
import {
  allowedEvents,
  decideVote,
  progress,
  START_CLOCK,
  tally,
  validateBallot,
  type Ballot,
  type Clock,
  type ProgressEvent,
} from './progress';

const { A, B, C, D, E } = P;
const at = (day: number, phase: Phase): Clock => ({ day, phase });

describe('段階の遷移（設計 4.2 の表の全行）', () => {
  const rows: [string, Clock, ProgressEvent, Clock][] = [
    ['setup → night0', START_CLOCK, { type: 'begin' }, at(0, 'night0')],
    ['night0 → morning（1日目）', at(0, 'night0'), { type: 'endNight' }, at(1, 'morning')],
    ['morning → day', at(1, 'morning'), { type: 'endMorning', winner: null }, at(1, 'day')],
    [
      'morning → ended（朝の発表で決着）',
      at(3, 'morning'),
      { type: 'endMorning', winner: 'wolf' },
      at(3, 'ended'),
    ],
    ['day → vote', at(1, 'day'), { type: 'startVote' }, at(1, 'vote')],
    ['vote → day（投票の前に議論へ戻る。UX-12）', at(2, 'vote'), { type: 'backToTalk' }, at(2, 'day')],
    [
      'vote → execution（最多が1人）',
      at(1, 'vote'),
      { type: 'countVotes', outcome: { kind: 'execute', target: A } },
      at(1, 'execution'),
    ],
    [
      'vote → runoff（同数）',
      at(1, 'vote'),
      { type: 'countVotes', outcome: { kind: 'runoff', candidates: [A, B] } },
      at(1, 'runoff'),
    ],
    [
      'vote → night（票なし）',
      at(1, 'vote'),
      { type: 'countVotes', outcome: { kind: 'noExecution' } },
      at(1, 'night'),
    ],
    [
      'runoff → execution（決選で決まった）',
      at(2, 'runoff'),
      { type: 'countVotes', outcome: { kind: 'execute', target: B } },
      at(2, 'execution'),
    ],
    [
      'runoff → night（再び同数で処刑なし）',
      at(2, 'runoff'),
      { type: 'countVotes', outcome: { kind: 'noExecution' } },
      at(2, 'night'),
    ],
    ['execution → night', at(2, 'execution'), { type: 'endExecution', winner: null }, at(2, 'night')],
    [
      'execution → ended（処刑の後に決着）',
      at(2, 'execution'),
      { type: 'endExecution', winner: 'village' },
      at(2, 'ended'),
    ],
    ['night → morning（日が進む）', at(2, 'night'), { type: 'endNight' }, at(3, 'morning')],
  ];
  it.each(rows)('%s', (_name, from, event, expected) => {
    const step = progress(from, event);
    expect(step.clock).toEqual(expected);
    expect(step.facts.at(-1)).toEqual({ kind: 'phase', day: expected.day, phase: expected.phase });
    if (expected.phase === 'ended') expect(step.winner).toBe('winner' in event ? event.winner : undefined);
    else expect(step.winner).toBeUndefined();
  });
  it('処刑のときは処刑の事実も返す', () => {
    const step = progress(at(1, 'vote'), { type: 'countVotes', outcome: { kind: 'execute', target: C } });
    expect(step.facts).toEqual([
      { kind: 'execute', day: 1, target: C },
      { kind: 'phase', day: 1, phase: 'execution' },
    ]);
  });
  it('表にない遷移は例外', () => {
    for (const phase of PHASES) {
      const allowed = new Set(allowedEvents(phase));
      const events: ProgressEvent[] = [
        { type: 'begin' },
        { type: 'endNight' },
        { type: 'endMorning', winner: null },
        { type: 'startVote' },
        { type: 'backToTalk' },
        { type: 'countVotes', outcome: { kind: 'noExecution' } },
        { type: 'endExecution', winner: null },
      ];
      for (const e of events) {
        if (allowed.has(e.type)) expect(() => progress(at(1, phase), e)).not.toThrow();
        else expect(() => progress(at(1, phase), e)).toThrow();
      }
    }
  });
  it('決選の同数は decideVote で処理してから渡す', () => {
    expect(() =>
      progress(at(1, 'runoff'), { type: 'countVotes', outcome: { kind: 'runoff', candidates: [A, B] } }),
    ).toThrow();
    expect(() =>
      progress(at(1, 'vote'), { type: 'countVotes', outcome: { kind: 'runoff', candidates: [A] } }),
    ).toThrow();
  });
  it('どんな順で進めても、夜を越えるたびに日が1つ進み、ended の後は進めない', async () => {
    await fc.assert(
      fc.property(fc.array(fc.nat(), { maxLength: 60 }), (choices) => {
        let clock = START_CLOCK;
        let nights = 0;
        for (const c of choices) {
          if (clock.phase === 'ended') {
            expect(allowedEvents('ended')).toEqual([]);
            break;
          }
          const type = allowedEvents(clock.phase)[0]!;
          const event: ProgressEvent =
            type === 'endMorning' || type === 'endExecution'
              ? { type, winner: c % 11 === 0 ? 'village' : null }
              : type === 'countVotes'
                ? {
                    type,
                    outcome:
                      c % 3 === 0
                        ? { kind: 'execute', target: A }
                        : c % 3 === 1 && clock.phase === 'vote'
                          ? { kind: 'runoff', candidates: [A, B] }
                          : { kind: 'noExecution' },
                  }
                : { type };
          const next = progress(clock, event).clock;
          if (type === 'endNight') {
            nights++;
            expect(next.day).toBe(clock.day + 1);
          } else expect(next.day).toBe(clock.day);
          clock = next;
        }
        expect(clock.day).toBe(nights);
      }),
    );
  });
});

describe('投票の集計', () => {
  const reg = regulationOf({ werewolf: 1, villager: 4 });
  const v = (by: typeof A, target: typeof A): Ballot => ({ by, target });
  it('最多が1人なら処刑', () => {
    expect(
      decideVote([v(A, C), v(B, C), v(C, A), v(D, A), v(E, C)], { runoff: false, regulation: reg }),
    ).toEqual({ kind: 'execute', target: C });
  });
  it('同数なら決選（候補は票の入った順）', () => {
    expect(decideVote([v(A, D), v(B, C), v(C, D), v(D, C)], { runoff: false, regulation: reg })).toEqual({
      kind: 'runoff',
      candidates: [D, C],
    });
  });
  it('決選も同数なら、レギュレーションが none なら処刑なし', () => {
    expect(decideVote([v(A, D), v(B, C)], { runoff: true, regulation: { runoffTie: 'none' } })).toEqual({
      kind: 'noExecution',
    });
  });
  it('決選も同数で random なら、乱数で候補から1人（同じ乱数なら同じ人）', () => {
    const ballots = [v(A, D), v(B, C), v(E, B)];
    const one = decideVote(ballots, { runoff: true, regulation: { runoffTie: 'random' }, rng: testRng(1) });
    expect(one.kind).toBe('execute');
    expect([B, C, D]).toContain(one.kind === 'execute' ? one.target : undefined);
    expect(
      decideVote(ballots, { runoff: true, regulation: { runoffTie: 'random' }, rng: testRng(1) }),
    ).toEqual(one);
    expect(() => decideVote(ballots, { runoff: true, regulation: { runoffTie: 'random' } })).toThrow();
  });
  it('票がなければ処刑なし', () => {
    expect(decideVote([], { runoff: false, regulation: reg })).toEqual({ kind: 'noExecution' });
  });
  it('同じ人の票は最後の1票だけ数える', () => {
    const t = tally([v(A, B), v(A, C), v(D, C)]);
    expect(t.counts.get(C)).toBe(2);
    expect(t.counts.has(B)).toBe(false);
    expect(t.top).toEqual([C]);
    expect(t.max).toBe(2);
  });
  it('票の検査', () => {
    const alive = new Set([A, B, C]);
    expect(validateBallot(v(A, B), alive)).toBeNull();
    expect(validateBallot(v(D, B), alive)).not.toBeNull();
    expect(validateBallot(v(A, D), alive)).not.toBeNull();
    expect(validateBallot(v(A, A), alive)).not.toBeNull();
    expect(validateBallot(v(A, C), alive, [B])).not.toBeNull();
    expect(validateBallot(v(A, B), alive, [B, C])).toBeNull();
  });
});
