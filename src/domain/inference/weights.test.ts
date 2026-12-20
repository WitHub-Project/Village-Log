import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { boardOf, firstPlayers, P, regulationOf } from '../test-support/builders';
import { SPEC_FEATURE_MULTIPLIERS as R } from '../test-support/rules';
import { EMPTY_KNOWLEDGE, type Fact, type PlayerId, type RelationType } from '../types';
import { countFeatures, logMultipliersOf, strongestEvidence } from './features';
import { DEFAULT_LINE_WEIGHTS, pairWeights } from './lines';
import { oracleInfer } from './oracle';
import { isInsufficient, roundForDisplay, weighInference } from './weights';

const { A, B, C, D, E, F, G } = P;
const nine = regulationOf({ werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 });
const five = regulationOf({ werewolf: 1, madman: 1, seer: 1, villager: 2 });
const rel = (day: number, from: PlayerId, to: PlayerId, type: RelationType): Fact => ({
  kind: 'relation',
  day,
  from,
  to,
  type,
});
const talk = (day: number, by: PlayerId, ...mentions: PlayerId[]): Fact => ({
  kind: 'talk',
  day,
  by,
  mentions,
});
const features = (n: number, facts: Fact[], black: PlayerId[] = []) =>
  countFeatures(boardOf(firstPlayers(n), facts), {
    confirmedBlack: new Set(black),
    lineWeights: DEFAULT_LINE_WEIGHTS,
  });

describe('特徴を数える（仕様 5.4）', () => {
  it('黒判定を受けた人を庇った（黒が出た日以降だけ）', () => {
    const f = features(5, [
      rel(1, C, B, 'defend'),
      { kind: 'divine', day: 2, by: A, target: B, result: 'black' },
      rel(2, C, B, 'defend'),
      rel(3, D, B, 'defend'),
    ]);
    expect(f[C]).toEqual([{ feature: 'defendedBlack', count: 1, related: B }]);
    expect(f[D]).toEqual([{ feature: 'defendedBlack', count: 1, related: B }]);
  });
  it('投票先を直前で変えた（宣言と違う投票の日数）', () => {
    const f = features(5, [
      { kind: 'voteDeclare', day: 1, by: A, target: B },
      { kind: 'vote', day: 1, by: A, target: C, runoff: false },
      { kind: 'voteDeclare', day: 1, by: D, target: B },
      { kind: 'vote', day: 1, by: D, target: B, runoff: false },
    ]);
    expect(f[A]).toEqual([{ feature: 'lateVoteChange', count: 1 }]);
    expect(f[D]).toEqual([]);
  });
  it('発言や言及が極端に少ない（生存者の下位20%）', () => {
    const f = features(5, [talk(1, A, B), talk(1, B, A), talk(1, C, A), talk(1, D, A, B), talk(1, A)]);
    expect(f[E]).toEqual([{ feature: 'quiet', count: 1 }]);
    expect(f[A]).toEqual([]);
    // だれも話していなければ数えない
    expect(Object.values(features(5, [])).flat()).toEqual([]);
  });
  it('理由のない意見の変更', () => {
    const f = features(5, [rel(1, A, B, 'defend'), rel(1, A, B, 'suspect'), rel(2, A, B, 'agree')]);
    expect(f[A]).toEqual([{ feature: 'unexplainedFlip', count: 2 }]);
  });
  it('同調ばかりで自分の意見がない', () => {
    expect(features(5, [rel(1, A, B, 'agree'), rel(1, A, C, 'agree')])[A]).toEqual([
      { feature: 'followerOnly', count: 1 },
    ]);
    expect(features(5, [rel(1, A, B, 'agree'), rel(1, A, C, 'agree'), rel(1, A, D, 'suspect')])[A]).toEqual(
      [],
    );
  });
  it('確黒と同じ投票を繰り返した・早くから疑っていた・ライン', () => {
    const vote = (day: number, by: PlayerId, target: PlayerId): Fact => ({
      kind: 'vote',
      day,
      by,
      target,
      runoff: false,
    });
    const f = features(
      7,
      [
        rel(1, D, B, 'suspect'),
        vote(1, B, E),
        vote(1, C, E),
        vote(2, B, F),
        vote(2, C, F),
        rel(2, C, B, 'defend'),
        { kind: 'medium', day: 3, by: G, target: B, result: 'black' },
        rel(3, E, B, 'suspect'),
      ],
      [B],
    );
    expect(f[C]).toEqual([
      { feature: 'votedWithBlack', count: 2, related: B },
      { feature: 'lineWithBlack', count: 2, related: B },
    ]);
    expect(f[D]).toEqual([{ feature: 'earlySuspectedBlack', count: 1, related: B }]);
    expect(f[E]).toEqual([]);
    expect(f[B]).toEqual([]);
  });
  it('L_j と根拠', () => {
    const ev = {
      [A]: [
        { feature: 'quiet', count: 1 },
        { feature: 'defendedBlack', count: 1, related: B },
      ],
      [B]: [],
    } as const;
    const L = logMultipliersOf(ev, R);
    expect(L[A]).toBeCloseTo(Math.log(1.2) + Math.log(1.5), 12);
    expect(L[B]).toBe(0);
    expect(strongestEvidence(ev[A]!, R)?.feature).toBe('defendedBlack');
    expect(
      strongestEvidence(
        [
          { feature: 'earlySuspectedBlack', count: 1 },
          { feature: 'quiet', count: 1 },
        ],
        R,
      )?.feature,
    ).toBe('earlySuspectedBlack');
    expect(strongestEvidence([], R)).toBeUndefined();
  });
});

describe('ライン', () => {
  it('辺の重みを2人ずつ合計する（向きは問わない）', () => {
    const board = boardOf(firstPlayers(5), [
      rel(1, A, B, 'defend'),
      rel(1, B, A, 'agree'),
      rel(1, C, D, 'suspect'),
      rel(1, C, D, 'question'),
      { kind: 'vote', day: 1, by: A, target: E, runoff: false },
      { kind: 'vote', day: 1, by: B, target: E, runoff: false },
      { kind: 'vote', day: 1, by: B, target: E, runoff: true },
    ]);
    expect(pairWeights(board)).toEqual([
      { a: A, b: B, weight: 2 },
      { a: C, b: D, weight: -1 },
    ]);
  });
});

describe('重み付きの推理', () => {
  const facts: Fact[] = [
    { kind: 'co', day: 1, by: A, role: 'seer' },
    { kind: 'co', day: 1, by: B, role: 'seer' },
    { kind: 'divine', day: 1, by: A, target: C, result: 'black' },
    rel(1, D, C, 'defend'),
    rel(1, E, F, 'agree'),
    rel(1, E, G, 'agree'),
  ];
  it('L_j を掛けた結果は、同じ倍率のオラクルと一致する', () => {
    const board = boardOf(firstPlayers(9), facts);
    const w = weighInference(board, EMPTY_KNOWLEDGE, nine, { features: R });
    const L = Object.fromEntries(Object.entries(w.players).map(([p, a]) => [p, a.logMultiplier]));
    const o = oracleInfer(board, EMPTY_KNOWLEDGE, nine, { logMultipliers: L });
    for (const p of board.players) expect(w.result.wolf[p]).toBeCloseTo(o.wolf[p]!, 9);
    expect(w.players[D]!.reason).toEqual({ feature: 'defendedBlack', count: 1, related: C });
    expect(w.players[D]!.wolf).toBeGreaterThan(w.base.wolf[D]!);
    expect(w.players[E]!.reason?.feature).toBe('followerOnly');
  });
  it('特徴を使わない（初級）なら重みなしと同じ', () => {
    const board = boardOf(firstPlayers(9), facts);
    const w = weighInference(board, EMPTY_KNOWLEDGE, nine, { features: R, useFeatures: false });
    for (const p of board.players) expect(w.result.wolf[p]).toBeCloseTo(w.base.wolf[p]!, 12);
  });
  it('倍率を人狼陣営に掛ける方式も選べる', () => {
    const board = boardOf(firstPlayers(9), facts);
    const w = weighInference(board, EMPTY_KNOWLEDGE, nine, { features: R, scope: 'wolfSide' });
    const L = Object.fromEntries(Object.entries(w.players).map(([p, a]) => [p, a.logMultiplier]));
    const o = oracleInfer(board, EMPTY_KNOWLEDGE, nine, { logMultipliers: L, multiplierScope: 'wolfSide' });
    for (const p of board.players) expect(w.result.madman[p]).toBeCloseTo(o.madman[p]!, 9);
  });
  it('確白・確黒は割合でなく確定と表示する', () => {
    // 5人村: 本物の占い師（自分）が C を黒と知っている
    const board = boardOf(firstPlayers(5), [{ kind: 'co', day: 1, by: A, role: 'seer' }]);
    const k = {
      self: A,
      role: 'seer' as const,
      privateResults: [{ kind: 'divine' as const, day: 1, by: A, target: C, result: 'black' as const }],
    };
    const w = weighInference(board, k, five, { features: R });
    expect(w.players[C]).toMatchObject({ status: 'confirmedBlack', display: 1 });
    expect(w.players[A]).toMatchObject({ status: 'confirmedWhite', display: 0 });
    expect(w.players[B]!.status).toBe('estimate');
  });
  it('内訳が0件', () => {
    const board = boardOf(firstPlayers(5), [
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'co', day: 1, by: B, role: 'seer' },
      { kind: 'co', day: 1, by: C, role: 'seer' },
      { kind: 'co', day: 1, by: D, role: 'seer' },
    ]);
    const w = weighInference(board, EMPTY_KNOWLEDGE, five, { features: R });
    expect(w.zero).toBe(true);
    expect(Object.values(w.players).every((a) => a.status === 'estimate')).toBe(true);
  });
  it('性質: どんな盤面でも、オラクルに同じ L_j を渡した結果と一致する（6人村）', async () => {
    const players = firstPlayers(6);
    const pid = fc.constantFrom(...players);
    const reg = regulationOf({ werewolf: 1, madman: 1, seer: 1, medium: 1, villager: 2 });
    const fact: fc.Arbitrary<Fact> = fc.oneof(
      fc.record({
        kind: fc.constant('co' as const),
        day: fc.constant(1),
        by: pid,
        role: fc.constantFrom('seer' as const, 'medium' as const),
      }),
      fc.record({
        kind: fc.constant('divine' as const),
        day: fc.integer({ min: 1, max: 2 }),
        by: pid,
        target: pid,
        result: fc.constantFrom('white' as const, 'black' as const),
      }),
      fc.record({
        kind: fc.constant('relation' as const),
        day: fc.integer({ min: 1, max: 3 }),
        from: pid,
        to: pid,
        type: fc.constantFrom<RelationType>('suspect', 'defend', 'agree', 'object'),
      }),
      fc.record({
        kind: fc.constant('vote' as const),
        day: fc.integer({ min: 1, max: 3 }),
        by: pid,
        target: pid,
        runoff: fc.constant(false),
      }),
      fc.record({
        kind: fc.constant('voteDeclare' as const),
        day: fc.integer({ min: 1, max: 3 }),
        by: pid,
        target: pid,
      }),
      fc.record({
        kind: fc.constant('talk' as const),
        day: fc.constant(1),
        by: pid,
        mentions: fc.array(pid, { maxLength: 2 }),
      }),
      fc.record({ kind: fc.constant('execute' as const), day: fc.integer({ min: 1, max: 2 }), target: pid }),
    );
    await fc.assert(
      fc.property(fc.array(fact, { maxLength: 14 }), (fs) => {
        const board = boardOf(players, fs);
        const w = weighInference(board, EMPTY_KNOWLEDGE, reg, { features: R });
        const L = Object.fromEntries(Object.entries(w.players).map(([p, a]) => [p, a.logMultiplier]));
        const o = oracleInfer(board, EMPTY_KNOWLEDGE, reg, { logMultipliers: L });
        expect(w.result.count).toBe(o.count);
        for (const p of players) expect(Math.abs(w.result.wolf[p]! - o.wolf[p]!)).toBeLessThanOrEqual(0.001);
      }),
      { numRuns: 300 },
    );
  });
});

describe('表示', () => {
  it('5%刻みで丸め、確定でなければ 0% と 100% にしない', () => {
    expect(roundForDisplay(0.333)).toBe(0.35);
    expect(roundForDisplay(0.312)).toBe(0.3);
    expect(roundForDisplay(0.001)).toBe(0.05);
    expect(roundForDisplay(0.999)).toBe(0.95);
    expect(roundForDisplay(1, 0.05, true)).toBe(1);
    expect(roundForDisplay(0, 0.05, true)).toBe(0);
    expect(roundForDisplay(0.42, 0.1)).toBe(0.4);
  });
  it('初日で結果も死者もなければ情報不足', () => {
    expect(isInsufficient(boardOf(firstPlayers(5), [{ kind: 'phase', day: 1, phase: 'day' }]))).toBe(true);
    expect(
      isInsufficient(
        boardOf(firstPlayers(5), [{ kind: 'divine', day: 1, by: A, target: B, result: 'white' }]),
      ),
    ).toBe(false);
    expect(isInsufficient(boardOf(firstPlayers(5), [{ kind: 'phase', day: 2, phase: 'day' }]))).toBe(false);
  });
});
