import { describe, expect, it } from 'vitest';
import { deal, firstNightReveal } from '../gm';
import { weighInference } from '../inference';
import { boardOf, firstPlayers, regulationOf } from '../test-support/builders';
import { testRng } from '../test-support/rng';
import { SPEC_FEATURE_MULTIPLIERS as R } from '../test-support/rules';
import type { Fact, PlayerId } from '../types';
import {
  coverKnowledge,
  cpuView,
  cpuViews,
  disownedBlacksOf,
  faceOf,
  settledWeights,
  UNCONTESTED_FACTOR,
  whitesOf,
} from './view';

const nine = regulationOf(
  { werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 },
  { firstNightSeer: 'random-white' },
);
const players = firstPlayers(9);
const secrets = firstNightReveal(
  deal({ players, regulation: nine, seed: 11, rng: testRng }),
  nine,
  11,
  testRng,
);
const byRole = (role: string) => players.filter((p) => secrets.roles[p] === role);
const [w1, w2] = byRole('werewolf') as [PlayerId, PlayerId];
const [seer] = byRole('seer') as [PlayerId];
const [villager] = byRole('villager') as [PlayerId];
const facts: Fact[] = [
  { kind: 'co', day: 1, by: seer, role: 'seer' },
  { kind: 'relation', day: 1, from: villager, to: w1, type: 'suspect' },
  { kind: 'relation', day: 1, from: w2, to: w1, type: 'defend' },
];
const board = boardOf(players, facts);

describe('CPU の見立て', () => {
  it('共有の表で作った見立ては、1体ずつ計算したものと同じ', () => {
    const views = cpuViews(board, nine, secrets.knowledge, players, { features: R });
    for (const p of players) {
      const solo = weighInference(board, secrets.knowledge[p]!, nine, { features: R });
      for (const q of players) expect(views[p]!.truth.result.wolf[q]).toBeCloseTo(solo.result.wolf[q]!, 12);
    }
  });
  it('人狼は本当の見立てで仲間を知り、表向きの見立てでは仲間を知らない村人として考える', () => {
    const v = cpuView(board, nine, secrets.knowledge[w1]!, { features: R });
    expect(v.truth.players[w1]!.status).toBe('confirmedBlack');
    expect(v.truth.players[w2]!.status).toBe('confirmedBlack');
    expect(v.cover.result.wolf[w1]).toBe(0);
    expect(v.cover.result.wolf[w2]!).toBeGreaterThan(0);
    expect(v.cover.result.wolf[w2]!).toBeLessThan(1);
    expect(coverKnowledge(secrets.knowledge[w1]!)).toEqual({
      self: w1,
      role: 'villager',
      privateResults: [],
    });
  });
  it('人狼以外は表向きも本当の見立てと同じ', () => {
    for (const p of [seer, villager]) {
      const v = cpuView(board, nine, secrets.knowledge[p]!, { features: R });
      expect(v.cover).toBe(v.truth);
    }
  });
  it('占い師は初日の白を知っている', () => {
    const v = cpuView(board, nine, secrets.knowledge[seer]!, { features: R });
    const [r] = secrets.knowledge[seer]!.privateResults;
    const target = (r as { target: PlayerId }).target;
    expect(v.truth.result.wolf[target]).toBe(0);
  });
  it('本物だと言った占い師は疑いにくくなる。確定した黒には勝てない（CPU-17）', () => {
    const b = boardOf(players, [...facts, { kind: 'co', day: 1, by: w1, role: 'seer' }]);
    for (const difficulty of ['easy', 'normal', 'hard'] as const) {
      const opts = { features: R, difficulty };
      const plain = cpuView(b, nine, secrets.knowledge[villager]!, opts);
      const v = cpuView(b, nine, secrets.knowledge[villager]!, { ...opts, vouched: w1 });
      expect(v.vouched).toBe(w1);
      expect(v.truth.result.wolf[w1]!).toBeLessThan(plain.truth.result.wolf[w1]! * 0.6);
      expect(v.truth.claimTruth.seer[w1]!).toBeGreaterThan(plain.truth.claimTruth.seer[w1]!);
      // 仲間を知っている人狼の見立てでは、黒のまま
      const mate = cpuView(b, nine, secrets.knowledge[w2]!, { ...opts, vouched: w1 });
      expect(mate.truth.result.wolf[w1]).toBe(1);
    }
  });
  it('本物だと言った占い師の白先も疑いにくくなる。もとの見立ては変えない（CPU-17）', () => {
    const [target] = players.filter((p) => ![seer, villager, w1].includes(p)) as [PlayerId];
    const b = boardOf(players, [
      ...facts,
      { kind: 'co', day: 1, by: w1, role: 'seer' },
      { kind: 'divine', day: 1, by: w1, target, result: 'white' },
    ]);
    for (const difficulty of ['easy', 'normal', 'hard'] as const) {
      const opts = { features: R, difficulty };
      const plain = cpuView(b, nine, secrets.knowledge[villager]!, opts);
      const v = cpuView(b, nine, secrets.knowledge[villager]!, { ...opts, vouched: w1 });
      expect(plain.vouchedWhites).toBeUndefined();
      expect(v.vouchedWhites).toEqual([target]);
      expect(v.truth.result.wolf[target]!).toBeLessThan(plain.truth.result.wolf[target]! * 0.6);
      expect(v.truth.base.wolf[target]).toBeCloseTo(plain.truth.base.wolf[target]!, 12);
    }
  });
  it('きょう怪しいと言った人は、少し疑いやすいまま。もとの見立てと確定した白は変えない（CPU-17）', () => {
    const [target] = players.filter((p) => ![seer, villager, w1].includes(p)) as [PlayerId];
    const [seen] = secrets.knowledge[seer]!.privateResults;
    const white = (seen as { target: PlayerId }).target;
    for (const difficulty of ['easy', 'normal', 'hard'] as const) {
      const opts = { features: R, difficulty };
      const plain = cpuView(board, nine, secrets.knowledge[villager]!, opts);
      const v = cpuView(board, nine, secrets.knowledge[villager]!, { ...opts, accused: target });
      expect(v.truth.result.wolf[target]!).toBeGreaterThan(plain.truth.result.wolf[target]!);
      expect(v.truth.result.wolf[target]!).toBeLessThan(plain.truth.result.wolf[target]! * 1.5);
      expect(v.truth.base.wolf[target]).toBeCloseTo(plain.truth.base.wolf[target]!, 12);
      // 人狼の見立ては変わらない
      const wolf = cpuView(board, nine, secrets.knowledge[w2]!, opts);
      const said = cpuView(board, nine, secrets.knowledge[w2]!, { ...opts, accused: target });
      expect(said.cover.result.wolf[target]).toBeCloseTo(wolf.cover.result.wolf[target]!, 12);
      const sure = cpuView(board, nine, secrets.knowledge[seer]!, { ...opts, accused: white });
      expect(sure.truth.result.wolf[white]).toBe(0);
    }
  });
  it('白先に数えないもの: 自分・対抗の占い師・本物でないと分かった占い師の結果（CPU-17）', () => {
    const [me, s, rival, x, y] = players as [PlayerId, PlayerId, PlayerId, PlayerId, PlayerId];
    const white = (target: PlayerId): Fact => ({ kind: 'divine', day: 1, by: s, target, result: 'white' });
    const said: Fact[] = [
      { kind: 'co', day: 1, by: s, role: 'seer' },
      { kind: 'co', day: 1, by: rival, role: 'seer' },
      ...[me, rival, x].map(white),
    ];
    const whites = (...more: Fact[]) => whitesOf(boardOf(players, [...said, ...more]), me, s);
    expect(whites()).toEqual([x]);
    expect(whitesOf(boardOf(players, said), me, undefined)).toEqual([]);
    const medium = (target: PlayerId, result: 'white' | 'black'): Fact[] => [
      { kind: 'co', day: 2, by: y, role: 'medium' },
      { kind: 'medium', day: 2, by: y, target, result },
    ];
    expect(whites(...medium(s, 'white'))).toEqual([x]);
    expect(whites(...medium(s, 'black'))).toEqual([]);
    expect(whites(...medium(rival, 'black'))).toEqual([]);
    expect(whites({ kind: 'divine', day: 2, by: s, target: me, result: 'black' })).toEqual([]);
  });
  it('偽物だと見た占い師だけが黒を出した人は、疑いにくくなる。もとの見立ては変えない（CPU-17）', () => {
    const [target] = players.filter((p) => ![seer, villager, w1, w2].includes(p)) as [PlayerId];
    const b = boardOf(players, [
      { kind: 'co', day: 1, by: seer, role: 'seer' },
      { kind: 'co', day: 1, by: w1, role: 'seer' },
      { kind: 'divine', day: 1, by: w1, target, result: 'black' },
    ]);
    for (const difficulty of ['easy', 'normal', 'hard'] as const) {
      const opts = { features: R, difficulty };
      const plain = cpuView(b, nine, secrets.knowledge[villager]!, opts);
      const v = cpuView(b, nine, secrets.knowledge[villager]!, { ...opts, disowned: new Set([w1]) });
      expect(v.truth.result.wolf[target]!).toBeLessThan(plain.truth.result.wolf[target]! * 0.6);
      expect(v.truth.claimTruth.seer[w1]!).toBeLessThan(plain.truth.claimTruth.seer[w1]!);
      expect(v.truth.base.wolf[target]).toBeCloseTo(plain.truth.base.wolf[target]!, 12);
    }
  });
  it('偽物だと見た占い師の黒先: 言う・疑う・前の日に票を入れる、のどれでも数える（CPU-17）', () => {
    const [me, s, rival, x, y] = players as [PlayerId, PlayerId, PlayerId, PlayerId, PlayerId];
    const co = (by: PlayerId, role: 'seer' | 'medium' = 'seer'): Fact => ({ kind: 'co', day: 1, by, role });
    const black = (by: PlayerId, target: PlayerId): Fact => ({
      kind: 'divine',
      day: 1,
      by,
      target,
      result: 'black',
    });
    const said: Fact[] = [co(s), co(rival), ...[me, rival, x].map((p) => black(s, p))];
    const fake = new Set([s]);
    const blacks = (more: Fact[], denied?: ReadonlySet<PlayerId>, vouched?: PlayerId) =>
      disownedBlacksOf(boardOf(players, [...said, ...more]), me, denied, vouched);
    // 自分と、対抗の占い師は入れない
    expect(blacks([], fake)).toEqual([x]);
    expect(blacks([])).toEqual([]);
    expect(blacks([{ kind: 'relation', day: 1, from: me, to: s, type: 'suspect' }])).toEqual([x]);
    const vote: Fact = { kind: 'vote', day: 1, by: me, target: s, runoff: false };
    expect(blacks([vote])).toEqual([]);
    // 本物だと言い直した、対抗も黒を出した、霊能の結果と合っている
    expect(blacks([], fake, s)).toEqual([]);
    expect(blacks([black(rival, x)], fake)).toEqual([]);
    const medium = (result: 'white' | 'black'): Fact[] => [
      co(y, 'medium'),
      { kind: 'medium', day: 2, by: y, target: rival, result },
    ];
    expect(blacks(medium('black'), fake)).toEqual([]);
    expect(blacks(medium('white'), fake)).toEqual([x]);
    // 前の日に票を入れた占い師
    expect(blacks([vote, { kind: 'phase', day: 2, phase: 'morning' }])).toEqual([x]);
    // 名乗った占い師が1人だけなら、黒を信じる
    expect(disownedBlacksOf(boardOf(players, [co(s), black(s, x)]), me, fake, undefined)).toEqual([]);
  });
  it('狂人は、疑ってみせる人をいちばん怪しいものとして話す。本当の見立ては変えない（CPU-17）', () => {
    const [mad] = byRole('madman') as [PlayerId];
    const k = secrets.knowledge[mad]!;
    const at = (difficulty: 'easy' | 'normal' | 'hard', more: Fact[] = [], accused?: PlayerId) =>
      cpuView(boardOf(players, [...facts, ...more]), nine, k, {
        features: R,
        difficulty,
        ...(accused !== undefined ? { accused } : {}),
      });
    for (const difficulty of ['normal', 'hard'] as const) {
      const v = at(difficulty);
      const cover = v.cover.result.wolf;
      expect(v.mark).toBeDefined();
      expect(v.mark).not.toBe(mad);
      for (const p of players) if (p !== v.mark) expect(cover[v.mark!]!).toBeGreaterThan(cover[p]!);
      expect(faceOf(v)).toBe(v.cover);
      // きょう怪しいと言った人がいれば、その人のまま
      expect(at(difficulty, [], villager).mark).toBe(villager);
      expect(at(difficulty, [], villager).truth.result.wolf[villager]).toBeCloseTo(
        v.truth.result.wolf[villager]!,
        12,
      );
      // 自分が黒を出した人が先。白を出した人は選ばない
      const said = (target: PlayerId, result: 'white' | 'black'): Fact[] => [
        { kind: 'co', day: 1, by: mad, role: 'seer' },
        { kind: 'divine', day: 1, by: mad, target, result },
      ];
      expect(at(difficulty, said(w1, 'black'), villager).mark).toBe(w1);
      expect(at(difficulty, said(villager, 'white'), villager).mark).not.toBe(villager);
    }
    // 初級の狂人は、村人と同じ見立てで話して入れる
    expect(at('easy').mark).toBeUndefined();
    const easy = at('easy');
    expect(easy.cover).toBe(easy.truth);
  });
  it('初級は特徴を使わない', () => {
    const b = boardOf(players, [
      ...facts,
      { kind: 'divine', day: 1, by: seer, target: w1, result: 'black' },
      { kind: 'relation', day: 1, from: w2, to: w1, type: 'defend' },
    ]);
    const easy = cpuView(b, nine, secrets.knowledge[villager]!, { features: R, difficulty: 'easy' });
    const normal = cpuView(b, nine, secrets.knowledge[villager]!, { features: R, difficulty: 'normal' });
    for (const p of players) expect(easy.truth.result.wolf[p]).toBeCloseTo(easy.truth.base.wolf[p]!, 12);
    expect(normal.truth.result.wolf[w2]).not.toBeCloseTo(normal.truth.base.wolf[w2]!, 6);
  });
  it('知識のない CPU は例外', () => {
    expect(() => cpuViews(board, nine, {}, [villager], { features: R })).toThrow();
  });
});

describe('対抗が出なかった役職の重み（ADR 0024）', () => {
  it('決まった役職だけを軽くし、もとの重みは変えない', () => {
    const base = { seer: 0.05, medium: 0.25 };
    expect(settledWeights(base)).toBe(base);
    const out = settledWeights(base, ['medium', 'knight'])!;
    expect(out.seer).toBe(0.05);
    expect(out.medium).toBeCloseTo(0.25 * UNCONTESTED_FACTOR.medium);
    expect(out.knight).toBeCloseTo(UNCONTESTED_FACTOR.knight);
    expect(base.medium).toBe(0.25);
  });
});
