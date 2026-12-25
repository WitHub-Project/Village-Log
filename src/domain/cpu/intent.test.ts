import { describe, expect, it } from 'vitest';
import type { CpuLineCategory, PersonalityParams } from '../content';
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
import { conversationOf, EMPTY_CONVERSATION } from './conversation';
import {
  dueIntent,
  openIntent,
  replyIntent,
  suspicionTarget,
  unansweredBias,
  type Addressed,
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

describe('疑った理由を聞かれたとき（CPU-18）', () => {
  it('自分がきょう黒を出した人なら、その結果を理由にする', () => {
    const suspect: Fact = { kind: 'relation', day: 1, from: A, to: D, type: 'suspect' };
    const ask = { from: H, kind: 'question', topic: 'reason' } as const;
    const said = replyIntent(ctx(A, [...seerCo, suspect], { day: 1 }), ask);
    expect(said).toMatchObject({ category: 'resultReport', target: D, result: { color: 'black' } });
    expect(replyIntent(ctx(H, [...seerCo, { ...suspect, from: H }], { day: 1 }), ask)).toMatchObject({
      category: 'suspect',
      target: D,
      spare: 'L-077',
    });
  });
});

describe('必ず話すこと（dueIntent）', () => {
  it('占い師は初日に CO', () => {
    expect(dueIntent(ctx(A, [], { day: 1 }))).toMatchObject({
      category: 'roleCo',
      claimRole: 'seer',
      mustSpeak: true,
      utterance: 'co',
    });
  });
  it('占い師の CO には初日の結果も付ける', () => {
    const k = {
      privateResults: [{ kind: 'divine' as const, day: 1, by: A, target: G, result: 'white' as const }],
    };
    expect(dueIntent(ctx(A, [], { day: 1, knowledge: k }))).toMatchObject({
      category: 'roleCo',
      claimRole: 'seer',
      result: { target: G, color: 'white' },
      target: G,
    });
  });
  it('CO 済みの占い師は、まだ言っていない結果を報告する', () => {
    const k = {
      privateResults: [{ kind: 'divine' as const, day: 2, by: A, target: G, result: 'white' as const }],
    };
    expect(dueIntent(ctx(A, seerCo, { knowledge: k }))).toMatchObject({
      category: 'resultReport',
      mustSpeak: true,
      result: { kind: 'divine', target: G, color: 'white' },
      utterance: 'divineReport',
    });
    // 報告済みなら出さない
    const done: Fact[] = [...seerCo, { kind: 'divine', day: 2, by: A, target: G, result: 'white' }];
    expect(dueIntent(ctx(A, done, { knowledge: k }))).toBeUndefined();
  });
  it('騎士は吊られそうなら名乗り、名乗ったら護衛先を言う', () => {
    const ballots = [
      { by: G, target: C },
      { by: H, target: C },
    ];
    expect(dueIntent(ctx(C, []))).toBeUndefined();
    expect(dueIntent(ctx(C, []), { ballots })).toMatchObject({ category: 'roleCo', claimRole: 'knight' });
    const guard = (day: number, target: PlayerId) => ({ kind: 'guard' as const, day, by: C, target });
    const k = { privateResults: [guard(1, G), guard(2, A)] };
    const claimed: Fact[] = [{ kind: 'co', day: 2, by: C, role: 'knight' }];
    expect(dueIntent(ctx(C, claimed, { knowledge: k }))).toMatchObject({
      category: 'resultReport',
      utterance: 'guardReport',
      target: A,
    });
    // きょうもう言っていれば、前の夜の分までさかのぼって言わない
    claimed.push({ kind: 'guardClaim', day: 2, by: C, target: A });
    expect(dueIntent(ctx(C, claimed, { knowledge: k }))).toBeUndefined();
  });
  it('人狼は騙りの方針どおり初日に CO し、その日の結果をまだ出していなければ偽の結果を出す', () => {
    expect(dueIntent(ctx(D, [], { day: 1 }), { fakeAs: 'seer' })).toMatchObject({
      category: 'roleCo',
      claimRole: 'seer',
    });
    const i = dueIntent(ctx(F, [{ kind: 'co', day: 1, by: F, role: 'seer' }]), { fakeAs: 'seer' });
    expect(i).toMatchObject({ category: 'resultReport', result: { kind: 'divine' } });
  });
  it('名乗らない村人には、必ず話すことはない', () => {
    expect(dueIntent(ctx(G, seerCo))).toBeUndefined();
  });
});

describe('向けられたことへの返事（replyIntent）', () => {
  const reply = (self: PlayerId, facts: Fact[], to: Addressed, you?: PlayerId) =>
    replyIntent(ctx(self, facts), to, you);
  it('質問には話題に合う答えを返す。話題が分からなければ、怪しい人を答える', () => {
    expect(reply(G, seerCo, { from: H, kind: 'question', topic: 'vote' })).toMatchObject({
      category: 'answer',
      target: H,
      topic: 'vote',
      mustSpeak: true,
    });
    expect(reply(G, seerCo, { from: H, kind: 'question' })).toMatchObject({ topic: 'suspect' });
  });
  it('占い師を名乗る人が、どちらが本物かを聞かれたら、自分が本物だと答える', () => {
    const both: Fact[] = [...seerCo, { kind: 'co', day: 1, by: F, role: 'seer' }];
    const asked: Addressed = { from: H, kind: 'question', topic: 'truth' };
    expect(reply(A, both, asked)).toMatchObject({ category: 'object', topic: 'truth', force: 'L-118' });
    expect(reply(G, both, asked)).toMatchObject({ category: 'answer', topic: 'truth' });
  });
  it('疑われたら言い返す。理由を言われていれば、その理由に答える', () => {
    expect(reply(G, seerCo, { from: H, kind: 'suspect', setId: 'L-060' })).toMatchObject({
      category: 'object',
      target: H,
      mustSpeak: false,
      prefer: ['L-116'],
    });
    // 言われていないことの言い訳はしない
    expect(reply(G, seerCo, { from: H, kind: 'suspect', setId: 'L-078' }).avoid).toContain('L-111');
    // あなたに疑われたときは必ず返す
    expect(reply(G, seerCo, { from: H, kind: 'suspect' }, H).mustSpeak).toBe(true);
  });
  it('理由を聞かれたら、自分が言ったこと（疑い・庇い）の理由を答える', () => {
    const why: Addressed = { from: H, kind: 'question', topic: 'reason' };
    const suspected: Fact[] = [...seerCo, { kind: 'relation', day: 2, from: G, to: I, type: 'suspect' }];
    expect(reply(G, suspected, why)).toMatchObject({ category: 'suspect', target: I, force: 'L-063' });
    const defended: Fact[] = [...seerCo, { kind: 'relation', day: 2, from: G, to: I, type: 'defend' }];
    expect(reply(G, defended, why)).toMatchObject({ category: 'answer', topic: 'defendReason' });
    expect(reply(G, seerCo, why)).toMatchObject({ category: 'answer', topic: 'reason' });
  });
  it('黒には言い返し、結果を聞かれたらきょうの結果を言い直す', () => {
    expect(reply(D, seerCo, { from: H, kind: 'question', topic: 'accused' }).category).toBe('object');
    expect(reply(D, seerCo, { from: A, kind: 'black' })).toMatchObject({ category: 'object', target: A });
    const today: Fact[] = [...seerCo, { kind: 'divine', day: 2, by: A, target: G, result: 'white' }];
    expect(reply(A, today, { from: H, kind: 'question', topic: 'result' })).toMatchObject({
      category: 'resultReport',
      result: { target: G, color: 'white' },
      utterance: 'divineReport',
    });
    expect(reply(G, today, { from: H, kind: 'question', topic: 'result' }).category).toBe('answer');
  });
  it('反論には考えを変えるか答え、庇われたら礼を言う', () => {
    expect(reply(G, seerCo, { from: H, kind: 'object' })).toMatchObject({
      category: 'answer',
      mustSpeak: false,
    });
    expect(reply(G, seerCo, { from: H, kind: 'defend' })).toMatchObject({ category: 'chat', target: H });
  });
});

describe('自分から出す話題（openIntent）', () => {
  it('村人は人狼度がしきい値を超えた人を疑う', () => {
    const c = ctx(G, seerCo, { personality: { suspicionThreshold: 0.1, speakProbability: 1 } });
    expect(suspicionTarget(c)).toBe(D);
    const seen = new Set<string>();
    for (let s = 0; s < 30; s++) {
      const i = openIntent({ ...c, rng: testRng(s) }, { round: 1 })!;
      seen.add(i.category);
      if (i.category === 'suspect') expect(i.target).toBe(D);
    }
    expect(seen.has('suspect')).toBe(true);
  });
  it('しきい値を超える人がいなければ疑わない', () => {
    expect(suspicionTarget(ctx(G, seerCo, { personality: { suspicionThreshold: 0.99 } }))).toBeUndefined();
  });
  it('慎重は、信じている占い師の黒か、2つ以上の根拠がないと疑わない', () => {
    const careful = { ...specPersonality('careful'), suspicionThreshold: 0.1 };
    expect(suspicionTarget(ctx(G, seerCo, { personality: careful }))).toBe(D);
    const noBlack = seerCo.slice(0, 1);
    expect(suspicionTarget(ctx(G, noBlack, { personality: careful }))).toBeUndefined();
    const evidence: Fact[] = [
      ...noBlack,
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
  it('もう疑いを言った人のことは、同じ日に繰り返さない', () => {
    const facts: Fact[] = [...seerCo, { kind: 'relation', day: 2, from: G, to: D, type: 'suspect' }];
    const c = ctx(G, facts, { personality: { suspicionThreshold: 0.1 } });
    for (let s = 0; s < 40; s++)
      expect(openIntent({ ...c, rng: testRng(s) }, { round: 2 })!.category).not.toBe('suspect');
  });
  it('手がかりが何もない初日の始めは、だれも疑わない', () => {
    const c = ctx(G, [], { day: 1, personality: { suspicionThreshold: 0 } });
    for (let s = 0; s < 40; s++)
      expect(
        openIntent(
          { ...c, rng: testRng(s) },
          { round: 1, conversation: { ...EMPTY_CONVERSATION, talks: 1 } },
        )!.category,
      ).not.toBe('suspect');
  });
  it('同じ人に質問を集めない。あなたへの質問はラウンドごとに1つまで', () => {
    const c = ctx(G, [], { day: 1 });
    const asked = new Map([
      [A, 1],
      [B, 2],
    ]);
    const targets = new Set<PlayerId>();
    for (let s = 0; s < 200; s++) {
      const i = openIntent(
        { ...c, rng: testRng(s) },
        { round: 1, you: A, conversation: { ...EMPTY_CONVERSATION, talks: 5, asked } },
      )!;
      if (i.category === 'question') targets.add(i.target!);
    }
    expect(targets.size).toBeGreaterThan(2);
    expect(targets.has(A)).toBe(false);
    expect(targets.has(B)).toBe(false);
  });
  it('最後のラウンドは投票宣言（投票先つき）。もう宣言していれば話さない', () => {
    const i = openIntent(ctx(G, seerCo), { round: 5, lastRound: true });
    expect(i).toMatchObject({ category: 'voteDeclare', voteFor: D, target: D });
    const done: Fact[] = [...seerCo, { kind: 'voteDeclare', day: 2, by: G, target: D }];
    expect(openIntent(ctx(G, done), { round: 5, lastRound: true })).toBeUndefined();
  });
});

describe('会話の流れを踏まえた話題（ADR 0024）', () => {
  const talk = (by: PlayerId): Fact => ({ kind: 'talk', day: 2, by, mentions: [] });
  const rel = (from: PlayerId, to: PlayerId, type: 'suspect' | 'question'): Fact => ({
    kind: 'relation',
    day: 2,
    from,
    to,
    type,
  });
  const many = (self: PlayerId, facts: Fact[], said: CpuLineCategory[] = []) =>
    Array.from({ length: 100 }, (_, seed) =>
      openIntent(ctx(self, facts, { seed }), { round: 3, conversation: conversationOf(facts, said) })!,
    );
  it('返事を待っている人と、自分がきょうもう聞いた人には質問しない', () => {
    const facts = [...seerCo, talk(H), rel(H, D, 'question'), talk(G), rel(G, F, 'question'), talk(F)];
    const asked = many(G, facts).filter((i) => i.category === 'question');
    expect(asked.length).toBeGreaterThan(0);
    for (const i of asked) expect([D, F]).not.toContain(i.target);
  });
  it('進め方の提案は1日に1人、占い先の希望は2人まで', () => {
    const fresh = many(G, seerCo).map((i) => i.category);
    expect(fresh).toEqual(expect.arrayContaining(['proposeProgress', 'requestTarget']));
    const later = many(G, seerCo, ['proposeProgress', 'requestTarget', 'requestTarget']).map(
      (i) => i.category,
    );
    expect(later).not.toContain('proposeProgress');
    expect(later).not.toContain('requestTarget');
  });
  it('騎士は、たくさんの人に疑われたら名乗る', () => {
    const facts = [G, H, I].flatMap((p) => [talk(p), rel(p, C, 'suspect')]);
    expect(dueIntent(ctx(C, facts))).toMatchObject({ category: 'roleCo', claimRole: 'knight' });
    expect(dueIntent(ctx(C, facts.slice(0, 4)))).toBeUndefined();
  });
  it('自分で白を出した人は疑わず、黒を出した人は庇わない', () => {
    const mine = (result: 'white' | 'black'): Fact[] => [
      { kind: 'co', day: 1, by: F, role: 'seer' },
      { kind: 'divine', day: 1, by: F, target: H, result },
      talk(G),
      rel(G, H, 'suspect'),
    ];
    for (let seed = 0; seed < 20; seed++)
      expect(
        suspicionTarget(ctx(F, mine('white'), { seed, personality: { suspicionThreshold: 0 } })),
      ).not.toBe(H);
    expect(many(F, mine('black')).filter((i) => i.category === 'defend' && i.target === H)).toEqual([]);
  });
  it('中級の人狼は、黒を出された仲間を庇わない', () => {
    const facts = [...seerCo, talk(G), rel(G, D, 'suspect')];
    const defends = (list: Fact[]) => many(E, list).some((i) => i.category === 'defend' && i.target === D);
    expect(defends(facts)).toBe(false);
    expect(defends(facts.slice(2))).toBe(true);
  });
  it('人狼は、知っているはずのない理由で疑いを取り下げない', () => {
    const facts = [seerCo[0]!, talk(E), rel(E, H, 'suspect')];
    expect(many(E, facts).map((i) => i.category)).not.toContain('changeOpinion');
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
});
