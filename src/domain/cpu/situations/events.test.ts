import { describe, expect, it } from 'vitest';
import cpuLines from '../../../../content/cpu-lines.v2.json';
import type { CpuLinesContent } from '../../content';
import { P } from '../../test-support/builders';
import { situationIds, type SituationCase } from '../../test-support/situations';

const sets = (cpuLines as CpuLinesContent).sets;
const { A, B, C, D, E, F, G, H } = P;
const ids = (c: SituationCase) => situationIds(sets, c).map((x) => x.id);
const top = (c: SituationCase) => situationIds(sets, c)[0]!;

describe('朝の反応（CPU-05）', () => {
  const morning = { category: 'morningReaction' as const };
  it('初日・2日目以降・平和な朝', () => {
    expect(top({ self: G, day: 1, intent: morning }).id).toBe('L-001');
    expect(ids({ self: G, intent: morning })).toEqual(['L-002']);
    expect(top({ self: G, intent: morning, events: { peaceful: true } }).id).toBe('L-003');
  });
  it('襲撃された人（占い師・霊能者・騎士・白・自分が疑っていた人）', () => {
    const co = (by: typeof A, role: 'seer' | 'medium' | 'knight') => ({
      kind: 'co' as const,
      day: 1,
      by,
      role,
    });
    expect(top({ self: G, intent: morning, events: { attacked: H } })).toMatchObject({
      id: 'L-004',
      target: H,
    });
    expect(
      top({
        self: G,
        facts: [co(A, 'seer'), { kind: 'attack', day: 2, target: A }],
        intent: morning,
        events: { attacked: A },
      }),
    ).toMatchObject({ id: 'L-005', target: A });
    expect(top({ self: G, facts: [co(B, 'medium')], intent: morning, events: { attacked: B } }).id).toBe(
      'L-014',
    );
    expect(top({ self: G, facts: [co(C, 'knight')], intent: morning, events: { attacked: C } }).id).toBe(
      'L-013',
    );
    expect(
      ids({
        self: G,
        facts: [co(A, 'seer'), { kind: 'divine', day: 1, by: A, target: H, result: 'white' }],
        intent: morning,
        events: { attacked: H },
      }),
    ).toContain('L-006');
    expect(
      top({
        self: G,
        facts: [{ kind: 'relation', day: 1, from: G, to: H, type: 'suspect' }],
        intent: morning,
        events: { attacked: H },
      }).id,
    ).toBe('L-007');
  });
  it('最終日・結果待ち・人狼を吊れた・村人を吊った・人数が減った', () => {
    expect(top({ self: G, intent: morning, events: { finalDay: true } }).id).toBe('L-008');
    expect(
      ids({
        self: G,
        facts: [
          { kind: 'co', day: 1, by: B, role: 'medium' },
          { kind: 'execute', day: 1, target: H },
        ],
        intent: morning,
        events: { executed: H },
      }),
    ).toContain('L-009');
    // 占って黒と知っている占い師
    const wolfExecuted = top({
      self: A,
      facts: [
        { kind: 'co', day: 1, by: A, role: 'seer' },
        { kind: 'divine', day: 1, by: A, target: E, result: 'black' },
        { kind: 'execute', day: 1, target: E },
      ],
      intent: morning,
      events: { executed: E },
      knowledge: { privateResults: [{ kind: 'divine', day: 1, by: A, target: E, result: 'black' }] },
    });
    expect(wolfExecuted).toMatchObject({ id: 'L-010', count: 1 });
    // 仲間を知っている人狼は、知っていることを顔に出さない
    expect(
      ids({
        self: D,
        facts: [{ kind: 'execute', day: 1, target: E }],
        intent: morning,
        events: { executed: E },
      }),
    ).not.toContain('L-010');
    expect(
      ids({
        self: G,
        facts: [
          { kind: 'execute', day: 1, target: H },
          { kind: 'co', day: 2, by: B, role: 'medium' },
          { kind: 'medium', day: 2, by: B, target: H, result: 'white' },
        ],
        intent: morning,
        events: { executed: H },
      }),
    ).toContain('L-011');
    const deaths = [H, P.I, A, C, B].map((target, i) => ({
      kind: i % 2 ? ('attack' as const) : ('execute' as const),
      day: 1 + i,
      target,
    }));
    expect(ids({ self: G, facts: deaths, intent: morning })).toContain('L-012');
  });
});

describe('処刑反応（CPU-05）', () => {
  const ex = { category: 'executionReaction' as const };
  it('処刑された人・黒先・決選・自分', () => {
    expect(ids({ self: G, intent: ex, events: { executed: H } })).toEqual(
      expect.arrayContaining(['L-270', 'L-275']),
    );
    expect(
      top({
        self: G,
        facts: [
          { kind: 'co', day: 1, by: A, role: 'seer' },
          { kind: 'divine', day: 1, by: A, target: H, result: 'black' },
        ],
        intent: ex,
        events: { executed: H },
      }).id,
    ).toBe('L-271');
    expect(top({ self: G, intent: ex, events: { runoff: true } }).id).toBe('L-272');
    expect(top({ self: G, intent: ex, events: { executed: G, beingExecuted: true } }).id).toBe('L-274');
  });
  it('人狼が吊れた（人狼は仲間が分かる）・思わぬ人', () => {
    expect(ids({ self: D, intent: ex, events: { executed: E } })).toContain('L-276');
    expect(ids({ self: D, intent: ex, events: { executed: G } })).toContain('L-273');
    expect(ids({ self: D, intent: ex, events: { executed: G } })).not.toContain('L-277');
  });
});

describe('勝敗（CPU-05）', () => {
  const end = { category: 'gameEnd' as const };
  it('陣営ごとの勝ち負け', () => {
    expect(ids({ self: G, intent: end, events: { winner: 'village' } })).toContain('L-290');
    expect(ids({ self: G, intent: end, events: { winner: 'village' } })).not.toContain('L-291');
    expect(ids({ self: D, intent: end, events: { winner: 'village' } })).toContain('L-291');
    expect(ids({ self: F, intent: end, events: { winner: 'wolf' } })).toContain('L-292');
    expect(ids({ self: G, intent: end, events: { winner: 'wolf' } })).toContain('L-293');
  });
  it('あなたを褒める・正体の明かし', () => {
    expect(
      situationIds(sets, { self: G, intent: end, events: { winner: 'village' }, you: H }).find(
        (x) => x.id === 'L-294',
      )?.target,
    ).toBe(H);
    expect(
      situationIds(sets, { self: D, intent: end, events: { winner: 'wolf' } }).find((x) => x.id === 'L-296')
        ?.role,
    ).toBe('werewolf');
  });
});

describe('遺言（CPU-05）', () => {
  const last = { category: 'lastWords' as const };
  it('村側は怪しい人を残し、人狼・騎士・占い師はそれぞれのセット', () => {
    expect(ids({ self: G, intent: last, events: { beingExecuted: true } })).toContain('L-262');
    expect(ids({ self: D, intent: last, events: { beingExecuted: true } })).toContain('L-264');
    expect(
      ids({
        self: C,
        facts: [{ kind: 'co', day: 1, by: C, role: 'knight' }],
        intent: last,
        events: { beingExecuted: true },
      }),
    ).toContain('L-265');
    const seer = situationIds(sets, {
      self: A,
      facts: [
        { kind: 'co', day: 1, by: A, role: 'seer' },
        { kind: 'divine', day: 1, by: A, target: D, result: 'black' },
      ],
      intent: last,
      events: { beingExecuted: true },
    });
    expect(seer[0]).toMatchObject({ id: 'L-263', target: D, color: 'black' });
  });
  it('処刑されないときは遺言のセットに当てはまらない（既定で埋める）', () => {
    expect(situationIds(sets, { self: G, intent: last })[0]!.fallback).toBe(true);
  });
});
