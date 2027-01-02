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
import type { Fact, Knowledge, PlayerId, PrivateResult, Role } from '../types';
import {
  argmax,
  attackWishes,
  chooseCo,
  chooseDivine,
  chooseGuard,
  chooseNightAction,
  chooseVote,
  combineAttack,
  dodgesGuard,
  fakeDivine,
  guardedFirst,
  isThreatened,
  planFakeClaims,
  waitsToFake,
  type PolicyContext,
} from './policy';
import { cpuView } from './view';

const { A, B, C, D, E, F, G, H, I } = P;
const nine = regulationOf({ werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 });
const players = firstPlayers(9);
// A 占い師・B 霊能者・C 騎士・D E 人狼・F 狂人・G H I 村人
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
const divineD: PrivateResult = { kind: 'divine', day: 1, by: A, target: D, result: 'black' };

function ctx(self: PlayerId, facts: Fact[], extra: Partial<Knowledge> = {}, seed = 1): PolicyContext {
  const board = boardOf(players, [{ kind: 'phase', day: 2, phase: 'day' }, ...facts]);
  const knowledge = { ...known[self]!, ...extra };
  return {
    board,
    regulation: nine,
    view: cpuView(board, nine, knowledge, { features: R, hiddenRoleWeights: HIDDEN }),
    personality: specPersonality('calm'),
    rng: testRng(seed),
  };
}

const seerCo: Fact[] = [
  { kind: 'co', day: 1, by: A, role: 'seer' },
  { kind: 'divine', day: 1, by: A, target: D, result: 'black' },
];

describe('投票（役職×場面）', () => {
  it('村人: 人狼度が最も高い人', () => {
    expect(chooseVote(ctx(G, seerCo))).toBe(D);
  });
  it('占い師: 自分の黒先', () => {
    expect(chooseVote(ctx(A, [], { privateResults: [divineD] }))).toBe(D);
  });
  it('見立てが変わらなければ、宣言した人に入れる（同点のたびに選び直さない）', () => {
    for (let s = 0; s < 20; s++) {
      expect(chooseVote(ctx(G, [], {}, s), [{ by: G, target: H }])).toBe(H);
      // 黒が出たら、宣言より見立てに従う
      expect(chooseVote(ctx(G, seerCo, {}, s), [{ by: G, target: H }])).toBe(D);
    }
  });
  it('対抗のいない騎士 CO には、名乗った日は入れない。黒か対抗が出ていれば見立てどおり', () => {
    const co = (by: PlayerId, day = 2): Fact => ({ kind: 'co', day, by, role: 'knight' });
    const wanted = [{ by: G, target: C }];
    const vote = (facts: Fact[]) => chooseVote({ ...ctx(G, facts), difficulty: 'hard' }, wanted);
    expect(vote([])).toBe(C);
    expect(vote([co(C)])).not.toBe(C);
    const black: Fact[] = [
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'divine', day: 2, by: A, target: C, result: 'black' },
    ];
    expect(vote([co(C), ...black])).toBe(C);
    expect(vote([co(C, 1)])).toBe(C);
    // 初級と中級は、名乗りを聞かずに入れる人もいる
    const easy = Array.from({ length: 40 }, (_, s) =>
      chooseVote({ ...ctx(G, [co(C)], {}, s), difficulty: 'easy' }, wanted),
    );
    expect(easy).toContain(C);
    expect(easy.some((p) => p !== C)).toBe(true);
    // ほかに入れる人がいなければ入れる（決選投票）
    expect(chooseVote(ctx(G, [co(C)]), [], [C])).toBe(C);
  });
  it('対抗のいない霊能者 CO には、名乗った日は入れない。黒か対抗が出ていれば見立てどおり（CPU-17）', () => {
    const co = (by: PlayerId, day = 2): Fact => ({ kind: 'co', day, by, role: 'medium' });
    const wanted = [{ by: G, target: C }];
    for (const difficulty of ['easy', 'normal', 'hard'] as const) {
      const vote = (facts: Fact[], from?: PlayerId[]) =>
        chooseVote({ ...ctx(G, facts), difficulty }, wanted, from);
      for (let s = 0; s < 10; s++)
        expect(chooseVote({ ...ctx(G, [co(C)], {}, s), difficulty }, wanted)).not.toBe(C);
      // ほかに入れる人がいなければ入れる（決選投票）
      expect(vote([co(C)], [C])).toBe(C);
    }
    const hard = (facts: Fact[]) => chooseVote({ ...ctx(G, facts), difficulty: 'hard' }, wanted);
    const black: Fact[] = [
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'divine', day: 2, by: A, target: C, result: 'black' },
    ];
    expect(hard([co(C), ...black])).toBe(C);
    expect([C, B]).toContain(hard([co(C), co(B)]));
  });
  it('人狼: 仲間以外で村人から見て人狼度が高い人', () => {
    const v = chooseVote(ctx(E, seerCo));
    expect(v).not.toBe(D);
    expect(v).not.toBe(E);
  });
  it('人狼: 仲間が吊られる流れなら多数派に合わせる', () => {
    const ballots = [G, H, I].map((by) => ({ by, target: D }));
    expect(chooseVote(ctx(E, seerCo), ballots)).toBe(D);
  });
  it('人狼: 宣言したら守る。仲間に半分より多い票が集まったときだけ、流れに合わせる', () => {
    const mine = { by: E, target: H };
    const against = (n: number) => [A, B, C, G].slice(0, n).map((by) => ({ by, target: D }));
    const others = [
      { by: F, target: H },
      { by: I, target: G },
    ];
    expect(chooseVote(ctx(E, seerCo), [mine, ...others, ...against(3)])).toBe(H);
    expect(chooseVote(ctx(E, seerCo), [mine, ...others, ...against(4)])).toBe(D);
  });
  describe('人狼以外を処刑すれば勝てる日の人狼（CPU-17）', () => {
    // 生きているのは D E（人狼）と F G H I
    const dead: Fact[] = [
      { kind: 'attack', day: 2, target: A },
      { kind: 'execute', day: 1, target: B },
      { kind: 'attack', day: 2, target: C },
    ];
    const ballots = (...list: [PlayerId, PlayerId][]) => list.map(([by, target]) => ({ by, target }));
    const vote = (self: PlayerId, list: [PlayerId, PlayerId][], difficulty: Difficulty = 'hard') =>
      chooseVote({ ...ctx(self, dead), difficulty }, ballots(...list));
    const close: [PlayerId, PlayerId][] = [
      [G, D],
      [H, D],
      [F, I],
    ];
    it('仲間より票が多くなるなら、宣言と違っても、人狼以外でいちばん票の多い人にまとめる', () => {
      expect(vote(D, close)).toBe(I);
      expect(vote(E, close)).toBe(I);
      expect(vote(E, [...close, [E, H]])).toBe(I);
      expect(vote(E, [...close, [E, H]], 'normal')).toBe(I);
    });
    it('並んだら、人狼どうしで同じ人を選ぶ', () => {
      const tied: [PlayerId, PlayerId][] = [
        [G, D],
        [H, I],
        [F, H],
        [I, D],
      ];
      expect(vote(D, tied)).toBe(vote(E, tied));
      expect([H, I]).toContain(vote(E, tied));
    });
    it('もう人狼以外が2票離して最多なら宣言を守り、まとめても足りなければ今までどおり', () => {
      const ahead: [PlayerId, PlayerId][] = [
        [F, I],
        [G, I],
        [E, H],
      ];
      expect(vote(E, ahead)).toBe(H);
      expect(vote(E, [...ahead, [H, D]])).toBe(I);
      expect(
        vote(E, [
          [G, D],
          [H, D],
          [I, D],
          [F, G],
        ]),
      ).toBe(D);
    });
    it('初級と、まだ続く日はまとめない', () => {
      expect(vote(E, [...close, [E, H]], 'easy')).not.toBe(D);
      const early = chooseVote({ ...ctx(E, []), difficulty: 'hard' }, ballots(...close, [E, H]));
      expect(early).toBe(H);
    });
  });
  it('狂人: 村人らしい人', () => {
    const c = ctx(F, seerCo);
    const v = chooseVote(c)!;
    const wolf = c.view.truth.result.wolf;
    for (const p of players) if (p !== F && p !== v) expect(wolf[v]!).toBeLessThanOrEqual(wolf[p]! + 1e-9);
  });
  it('狂人は、疑ってみせた人に入れる。宣言していればそのとおり、決選にいなければ村人らしい人（CPU-17）', () => {
    const c = ctx(F, seerCo);
    const mark = c.view.mark!;
    expect(chooseVote(c)).toBe(mark);
    const other = players.find((p) => p !== F && p !== mark)!;
    expect(chooseVote(c, [{ by: F, target: other }])).toBe(other);
    expect(chooseVote(c, [], [D, other === D ? A : other])).not.toBe(D);
  });
  it('狂人は、本物だと言った占い師には入れない（ほかに入れる人がいれば。CPU-17）', () => {
    const c = ctx(F, seerCo);
    const v = chooseVote(c)!;
    const said = { ...c, view: { ...c.view, vouched: v } };
    expect(chooseVote(said)).not.toBe(v);
    expect(chooseVote(said, [], [v])).toBe(v);
    // その占い師の白先にも入れない
    expect(chooseVote({ ...c, view: { ...c.view, vouchedWhites: [v] } })).not.toBe(v);
  });
  it('決選は候補の中から', () => {
    expect(chooseVote(ctx(G, seerCo), [], [B, C])).toMatch(/^[BC]$/);
  });
});

describe('夜の行動（役職×場面）', () => {
  it('占い師: CO していない・占っていない・確定していない人から', () => {
    const c = ctx(
      A,
      [
        { kind: 'co', day: 1, by: A, role: 'seer' },
        { kind: 'co', day: 1, by: B, role: 'medium' },
      ],
      { privateResults: [divineD] },
    );
    const t = chooseDivine(c)!;
    expect([A, B, D]).not.toContain(t);
    const again = { ...c, rng: testRng(1) };
    expect(chooseNightAction(again, 2)).toEqual({
      day: 2,
      kind: 'divine',
      actor: A,
      target: chooseDivine({ ...c, rng: testRng(1) }),
    });
  });
  it('騎士: 本物らしい占い師を守り、連続ガードの制限を守る', () => {
    const c = ctx(C, seerCo);
    expect(chooseGuard(c)).toBe(A);
    expect(chooseGuard(c, A)).not.toBe(A);
    expect(chooseGuard({ ...c, regulation: { ...nine, consecutiveGuard: true } }, A)).toBe(A);
    expect(chooseNightAction(c, 0)).toBeUndefined();
  });
  it('人狼: 本物らしい占い師を襲撃したがり、仲間は希望しない。全員の希望点を合計する', () => {
    const d = attackWishes(ctx(D, seerCo));
    const e = attackWishes(ctx(E, seerCo));
    expect(d[E]).toBeUndefined();
    expect(e[D]).toBeUndefined();
    expect(combineAttack([d, e], testRng(1))).toBe(A);
  });
  it('人狼: 最初の護衛の夜は、守られていそうな人を避けることがある（上級。CPU-17）', () => {
    const night = (facts: Fact[], day = 1, more: Partial<typeof nine> = {}): PolicyContext => {
      const c = ctx(E, facts);
      const board = boardOf(players, [{ kind: 'phase', day, phase: 'night' }, ...facts]);
      return { ...c, board, regulation: { ...nine, ...more } };
    };
    const first = night(seerCo);
    expect(guardedFirst(first)).toBe(A);
    // 黒を出された人狼の見立てでは、その占い師は偽物になる
    expect(guardedFirst({ ...first, view: ctx(D, seerCo).view })).toBeUndefined();
    expect(attackWishes(first, A)[A]).toBe(0);
    expect(combineAttack([attackWishes(first, A)], testRng(1))).not.toBe(A);
    expect(combineAttack([attackWishes(first)], testRng(1))).toBe(A);
    // 次の夜は続けて守れない。続けて守れる決まりなら、避けても同じ
    expect(guardedFirst(night(seerCo, 2))).toBeUndefined();
    expect(guardedFirst(night(seerCo, 1, { consecutiveGuard: true }))).toBeUndefined();
    // 名乗った騎士が死んでいれば、守る人はいない
    const dead: Fact[] = [
      { kind: 'co', day: 1, by: C, role: 'knight' },
      { kind: 'execute', day: 1, target: C },
    ];
    expect(guardedFirst(night([...seerCo, ...dead]))).toBeUndefined();
    const times = (d: 'easy' | 'normal' | 'hard') =>
      Array.from({ length: 200 }, (_, i) => dodgesGuard(testRng(i), d)).filter(Boolean).length;
    expect([times('easy'), times('normal')]).toEqual([0, 0]);
    expect(times('hard')).toBeGreaterThan(60);
    expect(times('hard')).toBeLessThan(140);
  });
  it('村人・霊能者・狂人は夜の行動なし（人狼の襲撃は combineAttack で）', () => {
    for (const p of [G, B, F, D]) expect(chooseNightAction(ctx(p, seerCo), 2)).toBeUndefined();
  });
});

describe('CO（役職×場面）', () => {
  it('占い師は初日に CO し、CO 済みなら何もしない', () => {
    expect(chooseCo(ctx(A, []))).toBe('seer');
    expect(chooseCo(ctx(A, seerCo))).toBeNull();
  });
  it('霊能者は対抗が出るか黒が出たら', () => {
    expect(chooseCo(ctx(B, []))).toBeNull();
    expect(chooseCo(ctx(B, [{ kind: 'co', day: 2, by: F, role: 'medium' }]))).toBe('medium');
    expect(
      chooseCo(
        ctx(B, [], { privateResults: [{ kind: 'medium', day: 2, by: B, target: D, result: 'black' }] }),
      ),
    ).toBe('medium');
  });
  it('騎士は吊られそうなときだけ', () => {
    expect(chooseCo(ctx(C, []))).toBeNull();
    expect(chooseCo(ctx(C, []), { threatened: true })).toBe('knight');
    // ほかの人が騎士を名乗ったら、対抗する
    expect(chooseCo(ctx(C, [{ kind: 'co', day: 2, by: D, role: 'knight' }]))).toBe('knight');
  });
  it('人狼・狂人は騙りの方針どおり。村人は CO しない', () => {
    expect(chooseCo(ctx(D, []), { fakeAs: 'seer' })).toBe('seer');
    expect(chooseCo(ctx(F, []), { fakeAs: null })).toBeNull();
    expect(chooseCo(ctx(G, []), { fakeAs: 'seer' })).toBeNull();
  });
  it('吊られそうか', () => {
    expect(
      isThreatened(C, [
        { by: A, target: C },
        { by: B, target: C },
      ]),
    ).toBe(true);
    expect(isThreatened(C, [{ by: A, target: C }])).toBe(false);
  });
});

describe('ゲーム理論に沿った動き（ADR 0024）', () => {
  const hard = (self: PlayerId, facts: Fact[], extra: Partial<Knowledge> = {}, seed = 1) => ({
    ...ctx(self, facts, extra, seed),
    difficulty: 'hard' as const,
  });
  it('騙りの占い師は、自分が黒と言った人に入れる（初級は気にしない）', () => {
    const facts: Fact[] = [
      ...seerCo,
      { kind: 'co', day: 1, by: F, role: 'seer' },
      { kind: 'divine', day: 1, by: F, target: H, result: 'black' },
    ];
    expect(chooseVote(hard(F, facts))).toBe(H);
    // 仲間に出した黒（わざとの切り捨て）には、自分からは入れない
    const onMate: Fact[] = [
      ...seerCo,
      { kind: 'co', day: 1, by: E, role: 'seer' },
      { kind: 'divine', day: 1, by: E, target: D, result: 'black' },
    ];
    expect(chooseVote(hard(E, onMate))).not.toBe(D);
  });
  it('宣言した人との差がわずかなら、宣言どおりに入れる', () => {
    const c = ctx(G, []);
    const wolf = c.view.truth.result.wolf;
    expect(Math.abs(wolf[H]! - wolf[I]!)).toBeLessThan(0.1);
    expect(chooseVote(c, [{ by: G, target: H }])).toBe(H);
    expect(chooseVote(c, [{ by: G, target: I }])).toBe(I);
    // 黒が出た人との差が大きければ、宣言より黒を選ぶ
    expect(chooseVote(ctx(G, seerCo), [{ by: G, target: H }])).toBe(D);
  });
  it('人狼は、仲間に白を出した占い師を本物と思わない', () => {
    const facts: Fact[] = [
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'divine', day: 1, by: A, target: G, result: 'white' },
      { kind: 'co', day: 1, by: F, role: 'seer' },
      { kind: 'divine', day: 1, by: F, target: E, result: 'white' },
    ];
    const smart = attackWishes(hard(D, facts));
    expect(smart[A]! - smart[F]!).toBeGreaterThan(1);
    const naive = attackWishes({ ...ctx(D, facts), difficulty: 'easy' });
    expect(Math.abs(naive[A]! - naive[F]!)).toBeLessThan(1);
  });
  it('上級の人狼の騙りは1ラウンド待ち、対抗が出ていれば名乗らない', () => {
    const day1 = (facts: Fact[]) => {
      const c = hard(D, facts);
      return { ...c, board: boardOf(players, [{ kind: 'phase', day: 1, phase: 'day' }, ...facts]) };
    };
    const one: Fact[] = [{ kind: 'co', day: 1, by: A, role: 'seer' }];
    const two: Fact[] = [...one, { kind: 'co', day: 1, by: F, role: 'seer' }];
    expect(chooseCo(day1([]), { fakeAs: 'seer', round: 1, waits: true })).toBeNull();
    expect(chooseCo(day1(one), { fakeAs: 'seer', round: 2, waits: true })).toBe('seer');
    expect(chooseCo(day1(two), { fakeAs: 'seer', round: 2, waits: true })).toBeNull();
    expect(chooseCo(hard(D, one), { fakeAs: 'seer', round: 2, waits: true })).toBeNull();
    // 狂人は待たない
    expect(chooseCo(hard(F, []), { fakeAs: 'seer', round: 1, waits: true })).toBe('seer');
    expect(waitsToFake(testRng(1), 'hard')).toBe(true);
    expect(waitsToFake(testRng(1), 'easy')).toBe(false);
  });
  it('霊能者は、結果を持って吊られそうなら白でも名乗る', () => {
    const white: PrivateResult = { kind: 'medium', day: 2, by: B, target: H, result: 'white' };
    expect(chooseCo(ctx(B, [], { privateResults: [white] }))).toBeNull();
    expect(chooseCo(ctx(B, [], { privateResults: [white] }), { threatened: true })).toBe('medium');
    expect(chooseCo(ctx(B, []), { threatened: true })).toBeNull();
  });
  it('騎士は、本物らしい占い師がいなければ、本物らしい霊能者を守る', () => {
    const facts: Fact[] = [
      { kind: 'execute', day: 1, target: D },
      { kind: 'co', day: 2, by: B, role: 'medium' },
      { kind: 'medium', day: 2, by: B, target: D, result: 'black' },
    ];
    const c = ctx(C, facts);
    const settled = {
      ...c,
      view: cpuView(c.board, nine, known[C]!, {
        features: R,
        hiddenRoleWeights: HIDDEN,
        settledRoles: ['medium'],
      }),
    };
    expect(settled.view.truth.claimTruth.medium[B]!).toBeGreaterThan(0.9);
    expect(settled.view.truth.claimTruth.medium[B]!).toBeGreaterThan(c.view.truth.claimTruth.medium[B]!);
    expect(chooseGuard(settled)).toBe(B);
  });
});

describe('騙りの方針', () => {
  const pers = (rate: number) =>
    Object.fromEntries(
      players.map((p) => [
        p,
        { ...specPersonality('bold'), fakeSeerRateAsWolf: rate, fakeRateAsMadman: rate },
      ]),
    );
  it('人狼で占い師を騙るのは1体まで。騙り率0なら騙らない', () => {
    for (let s = 0; s < 20; s++) {
      const plan = planFakeClaims(roles, pers(1), testRng(s));
      expect([plan[D], plan[E]].filter((x) => x === 'seer')).toHaveLength(1);
      expect(plan[F]).toBe('seer');
      expect(plan[G]).toBeNull();
    }
    const none = planFakeClaims(roles, pers(0), testRng(1));
    expect(Object.values(none).every((x) => x === null)).toBe(true);
  });
  it('初級は騙りが少ない', () => {
    let normal = 0;
    let easy = 0;
    for (let s = 0; s < 200; s++) {
      if (planFakeClaims(roles, pers(0.6), testRng(s))[F]) normal++;
      if (planFakeClaims(roles, pers(0.6), testRng(s), 'easy')[F]) easy++;
    }
    expect(easy).toBeLessThan(normal);
  });
  it('同じ乱数なら同じ方針', () => {
    expect(planFakeClaims(roles, pers(0.5), testRng(9))).toEqual(
      planFakeClaims(roles, pers(0.5), testRng(9)),
    );
  });
});

describe('偽の占い結果', () => {
  it('狂人: 村人らしい人に黒（人狼らしい人には白を出すこともある）', () => {
    const results = new Set<string>();
    for (let s = 0; s < 20; s++) {
      const r = fakeDivine(ctx(F, seerCo, {}, s))!;
      results.add(r.result);
      expect(r.target).not.toBe(F);
      expect(r.target).not.toBe(A);
    }
    expect(results.has('black')).toBe(true);
  });
  it('人狼: 初日は仲間以外に白', () => {
    const c = ctx(D, []);
    const day1 = { ...c, board: boardOf(players, [{ kind: 'phase', day: 1, phase: 'day' }]) };
    const r = fakeDivine(day1)!;
    expect(r.result).toBe('white');
    expect([D, E]).not.toContain(r.target);
  });
  it('人狼: 2日目以降の黒は仲間に出さない', () => {
    for (let s = 0; s < 20; s++) {
      const r = fakeDivine(ctx(D, seerCo, {}, s))!;
      expect([D, E]).not.toContain(r.target);
    }
  });
  it('出せる相手がいなければ undefined', () => {
    const c = ctx(F, []);
    expect(fakeDivine(c, players)).toBeUndefined();
  });
});

describe('同点の決め方', () => {
  it('同じ乱数なら同じ人、候補がなければ undefined', () => {
    const pool = [A, B, C, D];
    expect(argmax(pool, () => 1, testRng(3))).toBe(argmax(pool, () => 1, testRng(3)));
    expect(argmax([], () => 1, testRng(3))).toBeUndefined();
    expect(argmax(pool, (p) => (p === C ? 2 : 1), testRng(3))).toBe(C);
  });
});
