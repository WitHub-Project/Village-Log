import { describe, expect, it } from 'vitest';
import type { Difficulty } from '../content';
import { initialKnowledge } from '../gm/deal';
import { boardOf, firstPlayers, P, regulationOf } from '../test-support/builders';
import { testRng } from '../test-support/rng';
import {
  SPEC_FEATURE_MULTIPLIERS as R,
  SPEC_HIDDEN_ROLE_WEIGHTS as HIDDEN,
  specPersonality,
} from '../test-support/rules';
import type { Fact, Knowledge, PlayerId, Role } from '../types';
import { blunder, DIFFICULTY_PROFILES, lineExtras, profileOf } from './difficulty';
import { openIntent, type CpuIntent } from './intent';
import { chooseVote, fakeDivine, planFakeClaims, type PolicyContext } from './policy';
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
const day2 = (facts: Fact[]) => boardOf(players, [{ kind: 'phase', day: 2, phase: 'day' }, ...facts]);

function ctx(
  self: PlayerId,
  facts: Fact[],
  difficulty: Difficulty,
  seed = 1,
  extra: Partial<Knowledge> = {},
): PolicyContext {
  const board = day2(facts);
  const knowledge = { ...known[self]!, ...extra };
  return {
    board,
    regulation: nine,
    view: cpuView(board, nine, knowledge, { features: R, hiddenRoleWeights: HIDDEN, difficulty }),
    personality: specPersonality('calm'),
    rng: testRng(seed),
    difficulty,
  };
}

describe('難易度の設定（仕様 6.6）', () => {
  it('初級は特徴を使わず騙りが少なくわざと矛盾、中級は特徴、上級はラインと吊り数と票分けとパワープレイ', () => {
    expect(DIFFICULTY_PROFILES.easy).toMatchObject({
      useFeatures: false,
      wolvesProtectMates: false,
      madmanTargetsWhites: false,
    });
    expect(DIFFICULTY_PROFILES.easy.fakeRateScale).toBeLessThan(1);
    expect(DIFFICULTY_PROFILES.easy.followCrowd).toBeGreaterThan(0);
    expect(DIFFICULTY_PROFILES.easy.blunderRate).toBeGreaterThan(0);
    expect(DIFFICULTY_PROFILES.normal).toMatchObject({
      useFeatures: true,
      useLines: false,
      blunderRate: 0,
      powerPlay: false,
    });
    expect(DIFFICULTY_PROFILES.hard).toMatchObject({
      useFeatures: true,
      useLines: true,
      wolfVoteCap: 1,
      powerPlay: true,
      countExecutions: true,
    });
    expect(profileOf(undefined)).toBe(DIFFICULTY_PROFILES.normal);
  });
});

describe('見立て', () => {
  // H は黒を出された D を庇い、ラインもある
  const facts: Fact[] = [
    { kind: 'co', day: 1, by: A, role: 'seer' },
    { kind: 'divine', day: 1, by: A, target: D, result: 'black' },
    { kind: 'relation', day: 1, from: H, to: D, type: 'defend' },
    { kind: 'relation', day: 1, from: D, to: H, type: 'defend' },
  ];
  it('初級は特徴を使わない（庇っても人狼度が変わらない）', () => {
    const easy = ctx(G, facts, 'easy').view.truth;
    const normal = ctx(G, facts, 'normal').view.truth;
    expect(easy.result.wolf[H]).toBeCloseTo(easy.result.wolf[I]!, 9);
    expect(normal.result.wolf[H]!).toBeGreaterThan(normal.result.wolf[I]!);
  });
  it('上級はラインの相手が怪しい人をさらに怪しむ', () => {
    const normal = ctx(G, facts, 'normal').view.truth;
    const hard = ctx(G, facts, 'hard').view.truth;
    expect(hard.result.wolf[H]!).toBeGreaterThan(normal.result.wolf[H]!);
    expect(lineExtras(day2(facts), normal)[H]!).toBeGreaterThan(0);
  });
});

describe('初級の人狼のわざとの矛盾', () => {
  const base: CpuIntent = {
    self: D,
    mustSpeak: false,
    category: 'suspect',
    utterance: 'suspect',
    target: G,
  };
  it('疑われている仲間を庇う', () => {
    const board = day2([{ kind: 'relation', day: 2, from: G, to: E, type: 'suspect' }]);
    expect(blunder(base, board, known[D]!, testRng(1), 1)).toMatchObject({ category: 'defend', target: E });
  });
  it('前に庇った人を急に疑う', () => {
    const board = day2([{ kind: 'relation', day: 1, from: D, to: H, type: 'defend' }]);
    expect(blunder(base, board, known[D]!, testRng(1), 1)).toMatchObject({ category: 'suspect', target: H });
  });
  it('確率0・人狼でない・必ず話す意図はそのまま', () => {
    const board = day2([{ kind: 'relation', day: 2, from: G, to: E, type: 'suspect' }]);
    expect(blunder(base, board, known[D]!, testRng(1), 0)).toBe(base);
    // 同じ人への同じわざとは1日に1回だけ（ADR 0024）
    const done = day2([
      { kind: 'relation', day: 2, from: G, to: E, type: 'suspect' },
      { kind: 'relation', day: 2, from: D, to: E, type: 'defend' },
    ]);
    expect(blunder(base, done, known[D]!, testRng(1), 1)).toBe(base);
    expect(blunder({ ...base, self: G }, board, known[G]!, testRng(1), 1)).toEqual({ ...base, self: G });
    expect(blunder({ ...base, mustSpeak: true }, board, known[D]!, testRng(1), 1).category).toBe('suspect');
  });
});

describe('上級の投票', () => {
  it('人狼は、仲間の入れた人が3票差で先頭なら避けて票を分ける（票が要るときは合わせる）', () => {
    const ballots = [
      { by: E, target: G },
      { by: H, target: G },
      { by: I, target: G },
    ];
    // 2票差なら票が要るので、分けないことがある
    const close = [
      { by: E, target: G },
      { by: H, target: G },
      { by: I, target: H },
    ];
    const closeTargets = new Set(
      Array.from({ length: 30 }, (_, s) => chooseVote(ctx(D, [], 'hard', s), close)),
    );
    expect(closeTargets.size).toBeGreaterThan(0);
    const normalTargets = new Set(
      Array.from({ length: 20 }, (_, s) => chooseVote(ctx(D, [], 'normal', s), ballots)),
    );
    const hardTargets = new Set(
      Array.from({ length: 20 }, (_, s) => chooseVote(ctx(D, [], 'hard', s), ballots)),
    );
    expect(hardTargets.has(G)).toBe(false);
    expect(normalTargets.size).toBeGreaterThan(0);
  });
  it('村人は吊り数に余裕があれば、偽らしい占い師 CO から吊る', () => {
    // 本物の占い師 A が、対抗の F に黒を出した
    const facts: Fact[] = [
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'co', day: 1, by: F, role: 'seer' },
      { kind: 'divine', day: 1, by: A, target: I, result: 'white' },
    ];
    const c = ctx(A, facts, 'hard', 1, {
      privateResults: [{ kind: 'divine', day: 1, by: A, target: I, result: 'white' }],
    });
    expect(chooseVote(c)).toBe(F);
  });
});

describe('パワープレイと騙り', () => {
  const kinds = (self: PlayerId, difficulty: Difficulty) =>
    new Set(
      Array.from(
        { length: 30 },
        (_, s) => openIntent(ctx(self, [], difficulty, s), { round: 2, powerPlay: true })!.category,
      ),
    );
  it('人狼は上級だけが自分から持ちかけ、村人はどの難易度でも止めにかかる', () => {
    expect(kinds(D, 'normal').has('powerPlay')).toBe(false);
    expect(kinds(D, 'hard').has('powerPlay')).toBe(true);
    expect(kinds(G, 'easy').has('powerPlay')).toBe(true);
  });
  it('初級は騙りが少ない', () => {
    const personalities = Object.fromEntries(players.map((p) => [p, specPersonality('bold')]));
    const count = (d: Difficulty) =>
      Array.from(
        { length: 200 },
        (_, s) => Object.values(planFakeClaims(roles, personalities, testRng(s), d)).filter(Boolean).length,
      ).reduce((a, b) => a + b, 0);
    expect(count('easy')).toBeLessThan(count('normal'));
  });
});

describe('票の入れ方の違い', () => {
  it('上級の人狼は、自分の宣言どおりに入れる', () => {
    const ballots = [{ by: D, target: I }];
    for (let s = 0; s < 10; s++) expect(chooseVote(ctx(D, [], 'hard', s), ballots)).toBe(I);
  });
  it('初級の人狼は仲間を守らず、村人のふりの見立てで入れる（仲間に入れることもある）', () => {
    const facts: Fact[] = [
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'divine', day: 1, by: A, target: E, result: 'black' },
    ];
    expect(chooseVote(ctx(D, facts, 'easy'))).toBe(E);
    expect(chooseVote(ctx(D, facts, 'normal'))).not.toBe(E);
  });
  it('初級の狂人は白い人を狙わず、怪しい人に入れる', () => {
    const facts: Fact[] = [
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'divine', day: 1, by: A, target: E, result: 'black' },
    ];
    expect(chooseVote(ctx(F, facts, 'easy'))).toBe(E);
    expect(chooseVote(ctx(F, facts, 'normal'))).not.toBe(E);
  });
  it('初級の村人は、迷ったら投票宣言の多い人に寄せる', () => {
    const ballots = [
      { by: A, target: I },
      { by: B, target: I },
      { by: C, target: H },
    ];
    for (let s = 0; s < 10; s++) expect(chooseVote(ctx(G, [], 'easy', s), ballots)).toBe(I);
    // 本物だと言った占い師への票には、つられない（CPU-17）
    const c = ctx(G, [], 'easy');
    expect(chooseVote({ ...c, view: { ...c.view, vouched: I } }, ballots)).toBe(H);
    // その占い師の白先への票にも
    expect(chooseVote({ ...c, view: { ...c.view, vouchedWhites: [I] } }, ballots)).toBe(H);
  });
});

describe('初級の騙りの矛盾（C-03）', () => {
  it('前に占った人へ逆の結果を出し、確定情報だけでも偽物と分かる', () => {
    const facts: Fact[] = [
      { kind: 'co', day: 1, by: F, role: 'seer' },
      { kind: 'divine', day: 1, by: F, target: I, result: 'white' },
    ];
    const c = ctx(F, facts, 'easy');
    expect(fakeDivine(c)).toEqual({ target: I, result: 'black' });
    const after = ctx(G, [...facts, { kind: 'divine', day: 2, by: F, target: I, result: 'black' }], 'easy');
    expect(after.view.truth.claimTruth.seer[F]).toBe(0);
    expect(fakeDivine(ctx(F, facts, 'normal'))?.target).not.toBe(I);
  });
});
