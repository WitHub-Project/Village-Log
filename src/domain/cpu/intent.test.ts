import { describe, expect, it } from 'vitest';
import type { PersonalityParams } from '../content';
import { initialKnowledge } from '../gm/deal';
import { weighInference } from '../inference';
import { boardOf, firstPlayers, P, regulationOf } from '../test-support/builders';
import { testRng } from '../test-support/rng';
import {
  SPEC_FEATURE_MULTIPLIERS as R,
  SPEC_HIDDEN_ROLE_WEIGHTS as HIDDEN,
  specPersonality,
} from '../test-support/rules';
import type { Fact, Knowledge, PlayerId, Role } from '../types';
import {
  addressedSince,
  decideIntent,
  orderIntents,
  suspicionTarget,
  unansweredBias,
  type CpuIntent,
} from './intent';
import type { PolicyContext } from './policy';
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

function ctx(
  self: PlayerId,
  facts: Fact[],
  opts: {
    day?: number;
    knowledge?: Partial<Knowledge>;
    personality?: Partial<PersonalityParams>;
    seed?: number;
  } = {},
): PolicyContext {
  const board = boardOf(players, [{ kind: 'phase', day: opts.day ?? 2, phase: 'day' }, ...facts]);
  return {
    board,
    regulation: nine,
    view: cpuView(
      board,
      nine,
      { ...known[self]!, ...opts.knowledge },
      { features: R, hiddenRoleWeights: HIDDEN },
    ),
    personality: { ...specPersonality('calm'), ...opts.personality },
    rng: testRng(opts.seed ?? 1),
  };
}

const seerCo: Fact[] = [
  { kind: 'co', day: 1, by: A, role: 'seer' },
  { kind: 'divine', day: 1, by: A, target: D, result: 'black' },
];

describe('必ず話す意図', () => {
  it('占い師は初日に CO（優先度4）', () => {
    const i = decideIntent(ctx(A, [], { day: 1 }), { round: 1 });
    expect(i).toMatchObject({
      category: 'roleCo',
      claimRole: 'seer',
      mustSpeak: true,
      priority: 4,
      utterance: 'co',
    });
  });
  it('CO 済みの占い師は、まだ言っていない結果を報告する', () => {
    const k = {
      privateResults: [{ kind: 'divine' as const, day: 2, by: A, target: G, result: 'white' as const }],
    };
    const i = decideIntent(ctx(A, seerCo, { knowledge: k }), { round: 1 });
    expect(i).toMatchObject({
      category: 'resultReport',
      mustSpeak: true,
      result: { kind: 'divine', target: G, color: 'white' },
      utterance: 'divineReport',
    });
    // 報告済みなら出さない
    const done = decideIntent(
      ctx(A, [...seerCo, { kind: 'divine', day: 2, by: A, target: G, result: 'white' }], {
        knowledge: k,
        personality: { speakProbability: 0 },
      }),
      { round: 1 },
    );
    expect(done.category).not.toBe('resultReport');
  });
  it('騙りの占い師は、その日の結果をまだ出していなければ偽の結果を出す', () => {
    const facts: Fact[] = [{ kind: 'co', day: 1, by: F, role: 'seer' }];
    const i = decideIntent(ctx(F, facts), { round: 1, fakeAs: 'seer' });
    expect(i.category).toBe('resultReport');
    expect(i.result?.kind).toBe('divine');
  });
  it('疑われたら反論する（優先度3）', () => {
    const i = decideIntent(ctx(G, seerCo, { personality: { speakProbability: 0 } }), {
      round: 2,
      addressed: [{ from: H, kind: 'suspect' }],
    });
    expect(i).toMatchObject({ category: 'object', target: H, mustSpeak: true, priority: 3 });
  });
  it('占い師の CO には初日の結果も付ける', () => {
    const k = {
      privateResults: [{ kind: 'divine' as const, day: 1, by: A, target: G, result: 'white' as const }],
    };
    expect(decideIntent(ctx(A, [], { day: 1, knowledge: k }), { round: 1 })).toMatchObject({
      category: 'roleCo',
      claimRole: 'seer',
      result: { target: G, color: 'white' },
      target: G,
    });
  });
  it('人狼は騙りの方針どおり初日に CO', () => {
    expect(decideIntent(ctx(D, [], { day: 1 }), { round: 1, fakeAs: 'seer' })).toMatchObject({
      category: 'roleCo',
      claimRole: 'seer',
    });
  });
  it('名指しされたら、発言確率が0でも必ず答える（優先度3）', () => {
    const i = decideIntent(ctx(G, seerCo, { personality: { speakProbability: 0 } }), {
      round: 2,
      addressed: [{ from: H, kind: 'question' }],
    });
    expect(i).toMatchObject({ category: 'answer', target: H, mustSpeak: true, priority: 3 });
  });
});

describe('話すかどうかと内容', () => {
  it('発言確率が0なら、必ず話すこと以外は話さない', () => {
    const i = decideIntent(ctx(G, seerCo, { personality: { speakProbability: 0 } }), { round: 1 });
    expect(i.speak).toBe(false);
    expect(i.mustSpeak).toBe(false);
  });
  it('村人は人狼度がしきい値を超えた人を疑う', () => {
    const c = ctx(G, seerCo, { personality: { suspicionThreshold: 0.1, speakProbability: 1 } });
    expect(suspicionTarget(c)).toBe(D);
    const seen = new Set<string>();
    for (let s = 0; s < 30; s++) {
      const i = decideIntent({ ...c, rng: testRng(s) }, { round: 1 });
      seen.add(i.category);
      if (i.category === 'suspect') expect(i.target).toBe(D);
    }
    expect(seen.has('suspect')).toBe(true);
  });
  it('しきい値を超える人がいなければ疑わない', () => {
    expect(suspicionTarget(ctx(G, seerCo, { personality: { suspicionThreshold: 0.99 } }))).toBeUndefined();
  });
  it('慎重は根拠が2つ以上ないと疑わない', () => {
    const careful = { ...specPersonality('careful'), suspicionThreshold: 0.1 };
    expect(suspicionTarget(ctx(G, seerCo, { personality: careful }))).toBeUndefined();
    const evidence: Fact[] = [
      ...seerCo,
      { kind: 'relation', day: 2, from: H, to: C, type: 'defend' },
      { kind: 'relation', day: 2, from: H, to: C, type: 'suspect' },
      { kind: 'relation', day: 2, from: H, to: E, type: 'agree' },
      { kind: 'relation', day: 2, from: H, to: F, type: 'agree' },
      { kind: 'relation', day: 2, from: H, to: E, type: 'defend' },
      { kind: 'relation', day: 2, from: H, to: E, type: 'suspect' },
      { kind: 'voteDeclare', day: 1, by: H, target: A },
      { kind: 'vote', day: 1, by: H, target: B, runoff: false },
    ];
    const c = ctx(G, evidence, { personality: careful });
    const t = suspicionTarget(c);
    expect(t).toBeDefined();
    expect(c.view.truth.players[t!]!.evidence.length).toBeGreaterThanOrEqual(2);
  });
  it('人狼は仲間を疑わない', () => {
    for (let s = 0; s < 20; s++) {
      const t = suspicionTarget(ctx(E, seerCo, { personality: { suspicionThreshold: 0 }, seed: s }));
      expect(t).not.toBe(D);
    }
  });
  it('最後のラウンドは投票宣言（投票先つき）', () => {
    const i = decideIntent(ctx(G, seerCo, { personality: { speakProbability: 1 } }), {
      round: 5,
      lastRound: true,
    });
    expect(i).toMatchObject({ category: 'voteDeclare', voteFor: D, target: D });
  });
});

describe('発言の順番', () => {
  const mk = (self: PlayerId, priority: number, speak = true): CpuIntent => ({
    self,
    speak,
    mustSpeak: false,
    category: 'chat',
    utterance: 'chat',
    priority,
  });
  it('優先度の高い順、同じなら席順。話さない意図は外す', () => {
    const order = orderIntents([mk(C, 1), mk(B, 4), mk(D, 1), mk(E, 3, false), mk(A, 1)], players).map(
      (i) => i.self,
    );
    expect(order).toEqual([B, A, C, D]);
  });
});

describe('あなたへの質問と疑い', () => {
  it('答えなかった回数で疑いが少し上がる', () => {
    expect(unansweredBias(0)).toBe(0);
    expect(unansweredBias(2)).toBeCloseTo(2 * Math.log(1.1), 12);
    const board = boardOf(players, seerCo);
    const base = weighInference(board, known[G]!, nine, { features: R });
    const biased = weighInference(board, known[G]!, nine, {
      features: R,
      extraLogMultipliers: { [I]: unansweredBias(3) },
    });
    expect(biased.result.wolf[I]!).toBeGreaterThan(base.result.wolf[I]!);
  });
  it('自分に向けられた名指し', () => {
    const board = boardOf(players, [
      { kind: 'relation', day: 1, from: A, to: G, type: 'question' },
      { kind: 'relation', day: 1, from: B, to: G, type: 'agree' },
      { kind: 'relation', day: 1, from: C, to: G, type: 'suspect' },
      { kind: 'relation', day: 1, from: D, to: H, type: 'question' },
    ]);
    expect(addressedSince(board, G, 0)).toEqual([
      { from: A, kind: 'question' },
      { from: C, kind: 'suspect' },
    ]);
    expect(addressedSince(board, G, 2)).toEqual([{ from: C, kind: 'suspect' }]);
  });
});
