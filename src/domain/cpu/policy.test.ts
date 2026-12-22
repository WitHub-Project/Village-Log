import { describe, expect, it } from 'vitest';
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
  fakeDivine,
  isThreatened,
  planFakeClaims,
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
  it('対抗のいない騎士 CO には、名乗った日と翌日は入れない。黒か対抗が出ていれば見立てどおり', () => {
    const co = (by: PlayerId, day = 2): Fact => ({ kind: 'co', day, by, role: 'knight' });
    const wanted = [{ by: G, target: C }];
    const vote = (facts: Fact[]) => chooseVote(ctx(G, facts), wanted);
    expect(vote([])).toBe(C);
    expect(vote([co(C)])).not.toBe(C);
    const black: Fact[] = [
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'divine', day: 2, by: A, target: C, result: 'black' },
    ];
    expect(vote([co(C), ...black])).toBe(C);
    const day4: Fact = { kind: 'phase', day: 4, phase: 'day' };
    expect(vote([co(C), day4])).toBe(C);
    // ほかに入れる人がいなければ入れる（決選投票）
    expect(chooseVote(ctx(G, [co(C)]), [], [C])).toBe(C);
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
  it('狂人: 村人らしい人', () => {
    const c = ctx(F, seerCo);
    const v = chooseVote(c)!;
    const wolf = c.view.truth.result.wolf;
    for (const p of players) if (p !== F && p !== v) expect(wolf[v]!).toBeLessThanOrEqual(wolf[p]! + 1e-9);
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
