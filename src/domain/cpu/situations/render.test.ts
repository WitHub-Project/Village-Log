import { describe, expect, it } from 'vitest';
import cpuLines from '../../../../content/cpu-lines.v2.json';
import type { CpuLinesContent } from '../../content';
import { P } from '../../test-support/builders';
import { testRng } from '../../test-support/rng';
import { situationSetup, type SituationCase } from '../../test-support/situations';
import { PERSONALITIES, type Fact, type PlayerId } from '../../types';
import { chooseLine } from '../lines';
import { SITUATION_JUDGES } from './registry';

/**
 * 判定が当てはまったセットは、全ての性格×性別で文にでき、差し込み欄が残らず、自分の名前を言わない（CPU-04〜07 の見直し）。
 * 登録した判定は、どれかの場面で一度は当てはまることも確かめる。
 */
const sets = (cpuLines as CpuLinesContent).sets;
const { A, B, C, D, E, F, G, H, I } = P;
const nameOf = (p: PlayerId) => `名${p}`;
const co = (by: PlayerId, role: 'seer' | 'medium' | 'knight', day = 1): Fact => ({
  kind: 'co',
  day,
  by,
  role,
});
const divine = (by: PlayerId, target: PlayerId, result: 'white' | 'black', day = 1): Fact => ({
  kind: 'divine',
  day,
  by,
  target,
  result,
});
const rel = (from: PlayerId, to: PlayerId, type: 'suspect' | 'defend', day = 2): Fact => ({
  kind: 'relation',
  day,
  from,
  to,
  type,
});
const vote = (target: PlayerId) => ({ category: 'voteDeclare' as const, target, voteFor: target });
const guardK = { privateResults: [{ kind: 'guard' as const, day: 2, by: C, target: G }] };

/** 疑いの場面（対象は H。根拠ごとに盤面を作る）。 */
function suspectScenes(): SituationCase[] {
  const sus = (facts: Fact[], extra: Partial<SituationCase> = {}): SituationCase => ({
    self: G,
    facts,
    intent: { category: 'suspect', target: H },
    ...extra,
  });
  const talk = (by: PlayerId, mentions: PlayerId[], day = 1): Fact => ({ kind: 'talk', day, by, mentions });
  return [
    sus([A, B, C, D, E, F, I].flatMap((p) => [talk(p, [A]), talk(p, [B])])),
    sus([rel(H, A, 'suspect', 1), rel(H, A, 'defend', 1), rel(H, A, 'suspect', 2), rel(H, A, 'defend', 2)]),
    sus([co(A, 'seer'), divine(A, D, 'black'), rel(H, D, 'defend', 1)]),
    sus([
      { kind: 'voteDeclare', day: 1, by: H, target: A },
      { kind: 'vote', day: 1, by: H, target: B, runoff: false },
    ]),
    sus([
      rel(H, A, 'agree' as 'defend', 1),
      rel(H, B, 'agree' as 'defend', 1),
      rel(H, C, 'agree' as 'defend', 2),
    ]),
    sus([]),
    sus([rel(H, I, 'suspect', 1), { kind: 'attack', day: 2, target: I }]),
    sus([rel(H, I, 'defend', 1), rel(I, H, 'defend', 1), rel(H, I, 'defend', 2)]),
    {
      self: A,
      facts: [co(A, 'seer'), co(H, 'seer')],
      knowledge: { privateResults: [{ kind: 'divine', day: 1, by: A, target: I, result: 'white' }] },
      intent: { category: 'suspect', target: H },
    },
    { self: B, facts: [co(B, 'medium'), co(H, 'medium')], intent: { category: 'suspect', target: H } },
    sus([rel(H, G, 'suspect')]),
    sus([talk(H, [], 1), talk(H, [], 1), talk(H, [], 2)]),
    sus([co(A, 'seer'), divine(A, H, 'white')]),
    sus([rel(H, A, 'suspect'), rel(H, B, 'suspect'), rel(H, C, 'suspect')]),
    sus(
      [1, 2].flatMap((d): Fact[] => [
        { kind: 'vote', day: d, by: H, target: A, runoff: false },
        { kind: 'vote', day: d, by: I, target: A, runoff: false },
      ]),
      { day: 3 },
    ),
    sus([co(A, 'seer'), { kind: 'relation', day: 2, from: H, to: A, type: 'question' }]),
    sus([co(C, 'knight'), { kind: 'relation', day: 2, from: H, to: C, type: 'question' }]),
    sus([], { events: { finalDay: true } }),
    sus([co(A, 'seer'), divine(A, D, 'black'), rel(H, D, 'defend', 1), rel(D, H, 'defend', 1)]),
    sus([co(A, 'seer'), divine(A, H, 'black')]),
    { self: G, intent: { category: 'suspect', target: H }, you: H },
    sus([co(H, 'seer', 2)]),
    {
      self: A,
      facts: [co(A, 'seer'), co(H, 'seer'), divine(H, I, 'white'), divine(H, B, 'white', 2)],
      intent: { category: 'suspect', target: H },
    },
    sus([{ kind: 'relation', day: 2, from: I, to: H, type: 'question' }]),
    sus([{ kind: 'voteDeclare', day: 2, by: H, target: I }]),
    sus([talk(H, [A]), talk(H, [B])]),
    sus(
      [A, B, C, D].map((p) => talk(p, [H], 2)),
      { day: 3 },
    ),
    sus([co(A, 'seer'), divine(A, D, 'black', 2), rel(H, D, 'suspect', 2)]),
    sus([co(A, 'seer'), divine(A, H, 'black'), co(E, 'seer'), divine(E, I, 'black')]),
  ];
}

/** 質問・回答・反論の場面（自分は G、相手は H）。 */
function conversationScenes(): SituationCase[] {
  const talk = (by: PlayerId, mentions: PlayerId[], day = 1): Fact => ({ kind: 'talk', day, by, mentions });
  const flips = (p: PlayerId): Fact[] => [
    rel(p, A, 'suspect', 1),
    rel(p, A, 'defend', 1),
    rel(p, A, 'suspect', 2),
  ];
  const q = (facts: Fact[], extra: Partial<SituationCase> = {}): SituationCase => ({
    self: G,
    facts,
    intent: { category: 'question', target: H },
    ...extra,
  });
  const ans = (
    topic: NonNullable<SituationCase['intent']['topic']>,
    facts: Fact[] = [],
    extra: Partial<SituationCase> = {},
  ): SituationCase => ({
    self: G,
    facts,
    intent: { category: 'answer', target: H, topic },
    ...extra,
  });
  const obj = (facts: Fact[], extra: Partial<SituationCase> = {}): SituationCase => ({
    self: G,
    facts,
    intent: { category: 'object', target: H },
    ...extra,
  });
  const object = (from: PlayerId, to: PlayerId): Fact => ({
    kind: 'relation',
    day: 2,
    from,
    to,
    type: 'object',
  });
  return [
    q([]),
    q([co(A, 'seer'), co(E, 'seer'), divine(A, I, 'white')], { you: H }),
    q([rel(H, I, 'suspect')], { you: H }),
    q(flips(H)),
    q([co(H, 'seer'), divine(H, I, 'white')]),
    q([co(H, 'seer', 2)]),
    q([rel(H, I, 'defend')]),
    q([co(A, 'seer'), divine(A, H, 'black')]),
    q([co(A, 'seer'), divine(A, H, 'white')]),
    q([A, B, C, D, E, F, I].flatMap((p) => [talk(p, [A]), talk(p, [B])])),
    q([
      { kind: 'voteDeclare', day: 1, by: H, target: A },
      { kind: 'vote', day: 1, by: H, target: B, runoff: false },
    ]),
    q([rel(H, I, 'defend', 1), rel(I, H, 'defend', 1)]),
    q([co(B, 'medium'), { kind: 'execute', day: 1, target: I }], { events: { executed: I, attacked: E } }),
    q([], { day: 3, events: { finalDay: true } }),
    q([co(A, 'seer')], { self: A }),
    q([rel(I, G, 'suspect')]),
    {
      self: A,
      knowledge: { privateResults: [{ kind: 'divine', day: 1, by: A, target: H, result: 'white' }] },
      intent: { category: 'question', target: H },
    },
    ans('vote'),
    ans('suspect'),
    ans('truth', [co(A, 'seer'), co(E, 'seer')]),
    ans('reason'),
    ans('role'),
    { self: A, intent: { category: 'answer', target: H, topic: 'role' } },
    { self: A, facts: [co(A, 'seer')], intent: { category: 'answer', target: H, topic: 'divineReason' } },
    ans('lateCo', [co(G, 'seer', 2)]),
    ans('opinionChange'),
    ans('defendReason', [rel(G, I, 'defend')]),
    ans('voteChange'),
    ans('line', [rel(G, I, 'defend', 1), rel(I, G, 'defend', 1)]),
    ans('reason', [rel(H, G, 'suspect')], { you: H }),
    { self: D, intent: { category: 'answer', target: H }, you: H },
    ans('reason', [object(H, G)]),
    ans('reason', [object(H, G), co(A, 'seer'), divine(A, H, 'black')]),
    { self: B, facts: [co(B, 'medium')], intent: { category: 'answer', target: H, topic: 'result' } },
    { self: A, facts: [co(A, 'seer')], intent: { category: 'answer', target: H, topic: 'result' } },
    obj([]),
    obj([A, B, C, D, E, F, I].flatMap((p) => [talk(p, [A]), talk(p, [B])])),
    obj(flips(G)),
    obj([co(A, 'seer'), divine(A, G, 'black')]),
    { self: D, facts: [co(A, 'seer'), divine(A, D, 'black')], intent: { category: 'object', target: H } },
    obj([rel(G, I, 'defend', 1), rel(I, G, 'defend', 1)]),
    obj([
      { kind: 'voteDeclare', day: 1, by: G, target: A },
      { kind: 'vote', day: 1, by: G, target: B, runoff: false },
    ]),
    { self: A, facts: [co(A, 'seer')], intent: { category: 'object', target: H } },
    { self: B, facts: [co(B, 'medium')], intent: { category: 'object', target: H } },
    { self: C, facts: [co(C, 'knight')], intent: { category: 'object', target: H } },
    obj([], { you: H }),
    obj([rel(H, G, 'suspect'), rel(I, G, 'suspect'), rel(B, G, 'suspect')]),
    obj([co(A, 'seer'), divine(A, G, 'white')]),
  ];
}

/** 考察・まとめ・意見変更・保留の場面（自分は G）。 */
function analysisScenes(): SituationCase[] {
  const at = (
    category: SituationCase['intent']['category'],
    facts: Fact[] = [],
    extra: Partial<SituationCase> = {},
  ): SituationCase => ({
    self: G,
    facts,
    intent: { category },
    ...extra,
  });
  const twoSeers: Fact[] = [
    co(A, 'seer'),
    co(E, 'seer'),
    co(B, 'medium'),
    divine(A, H, 'white'),
    divine(E, I, 'black'),
  ];
  const votes = (d: number): Fact[] => [
    { kind: 'vote', day: d, by: H, target: C, runoff: false },
    { kind: 'vote', day: d, by: I, target: C, runoff: false },
  ];
  return [
    at('summarize', twoSeers),
    at(
      'summarize',
      [
        { kind: 'execute', day: 1, target: D },
        co(B, 'medium', 2),
        { kind: 'medium', day: 2, by: B, target: D, result: 'black' },
        ...votes(1),
      ],
      { events: { executed: D } },
    ),
    at('summarize', [], { events: { finalDay: true } }),
    at('summarize', [], { day: 1 }),
    at('summarize', [co(A, 'seer'), divine(A, D, 'black')]),
    at('summarize', [co(A, 'seer'), divine(A, H, 'white'), divine(A, D, 'black', 2)]),
    at('truthAnalysis', twoSeers),
    at('truthAnalysis', [co(A, 'seer'), co(E, 'seer', 2)]),
    at('truthAnalysis', [co(A, 'seer'), co(E, 'seer'), co(F, 'seer'), { kind: 'attack', day: 2, target: A }]),
    at('truthAnalysis', [
      co(A, 'seer'),
      co(E, 'seer', 2),
      divine(A, D, 'black'),
      { kind: 'execute', day: 1, target: D },
      co(B, 'medium', 2),
      { kind: 'medium', day: 2, by: B, target: D, result: 'black' },
    ]),
    at('truthAnalysis', [
      co(A, 'seer'),
      co(E, 'seer'),
      rel(A, E, 'suspect'),
      rel(E, A, 'suspect'),
      divine(A, H, 'white'),
    ]),
    at('truthAnalysis', [co(B, 'medium'), co(F, 'medium')]),
    {
      self: A,
      facts: [co(A, 'seer'), co(E, 'seer'), co(F, 'seer'), divine(E, G, 'black')],
      knowledge: { privateResults: [{ kind: 'divine', day: 1, by: A, target: G, result: 'white' }] },
      intent: { category: 'truthAnalysis' },
    },
    at('truthAnalysis', [co(A, 'seer'), co(E, 'seer'), divine(E, H, 'black')], { knowledge: {}, self: H }),
    at('lineAnalysis', [rel(H, I, 'defend', 1), rel(I, H, 'defend', 1)]),
    at('lineAnalysis', [rel(H, I, 'suspect'), rel(I, H, 'suspect')]),
    at('lineAnalysis', [...votes(1), ...votes(2)], { day: 3 }),
    {
      self: A,
      facts: [co(A, 'seer'), divine(A, D, 'black'), rel(H, D, 'defend', 1), rel(D, H, 'defend', 1)],
      knowledge: { privateResults: [{ kind: 'divine', day: 1, by: A, target: D, result: 'black' }] },
      intent: { category: 'lineAnalysis' },
    },
    {
      self: A,
      facts: [co(A, 'seer'), co(E, 'seer'), divine(E, I, 'white')],
      knowledge: { privateResults: [{ kind: 'divine', day: 1, by: A, target: H, result: 'white' }] },
      intent: { category: 'lineAnalysis' },
    },
    at('lineAnalysis'),
    at('breakdownAnalysis', [co(A, 'seer'), co(E, 'seer'), co(F, 'seer')]),
    at('breakdownAnalysis', [], { events: { finalDay: true } }),
    at(
      'breakdownAnalysis',
      [A, B, C, H].map((target, i): Fact => ({ kind: i % 2 ? 'attack' : 'execute', day: 1 + i, target })),
      { day: 4 },
    ),
    {
      self: H,
      facts: [{ kind: 'relation', day: 1, from: H, to: I, type: 'suspect' }],
      knowledge: {},
      intent: { category: 'changeOpinion', target: I },
    },
    {
      self: A,
      facts: [co(A, 'seer'), rel(A, H, 'suspect', 1)],
      knowledge: { privateResults: [{ kind: 'divine', day: 1, by: A, target: H, result: 'white' }] },
      intent: { category: 'changeOpinion', target: H },
    },
    {
      self: A,
      facts: [co(A, 'seer'), rel(A, D, 'defend', 1)],
      knowledge: { privateResults: [{ kind: 'divine', day: 1, by: A, target: D, result: 'black' }] },
      intent: { category: 'changeOpinion', target: D },
    },
    at('changeOpinion', [
      ...twoSeers,
      rel(G, I, 'suspect', 1),
      rel(G, I, 'defend', 1),
      rel(G, I, 'suspect', 2),
      { kind: 'execute', day: 1, target: C },
      { kind: 'medium', day: 2, by: B, target: C, result: 'white' },
      rel(G, C, 'suspect', 1),
      ...[A, B, E, F].map((f) => rel(f, H, 'suspect')),
    ]),
    at('hold', [co(A, 'seer')], { you: H }),
    at('hold', [], { day: 1 }),
  ];
}

/** ユーザーへの反応・雑談・パワープレイの場面（自分は G、あなたは H）。 */
function reactionScenes(): SituationCase[] {
  const chat = (facts: Fact[] = [], extra: Partial<SituationCase> = {}): SituationCase => ({
    self: G,
    facts,
    intent: { category: 'chat' },
    ...extra,
  });
  const user = (facts: Fact[] = [], extra: Partial<SituationCase> = {}): SituationCase => ({
    self: G,
    facts,
    intent: { category: 'userReaction', target: H },
    you: H,
    ...extra,
  });
  const r = (
    from: PlayerId,
    to: PlayerId,
    type: 'suspect' | 'defend' | 'object' | 'question' | 'answer',
  ): Fact => ({ kind: 'relation', day: 2, from, to, type });
  return [
    chat([co(A, 'seer', 2), r(I, H, 'answer')]),
    chat([co(A, 'seer'), co(E, 'seer'), co(F, 'seer')]),
    chat([], { day: 1, you: H }),
    chat([r(H, G, 'defend'), r(I, G, 'object'), r(B, G, 'suspect')]),
    chat([r(A, I, 'suspect'), r(B, I, 'suspect'), r(C, I, 'suspect'), r(D, I, 'suspect')]),
    chat([co(A, 'seer'), divine(A, D, 'black')], { knowledge: {} }),
    chat([], {
      self: A,
      knowledge: { privateResults: [{ kind: 'divine', day: 1, by: A, target: D, result: 'black' }] },
    }),
    user([r(H, I, 'suspect')]),
    user([]),
    user([r(I, H, 'question')]),
    user([co(A, 'seer'), divine(A, D, 'black'), r(H, D, 'suspect')]),
    user([r(H, I, 'suspect')], {
      self: A,
      knowledge: { privateResults: [{ kind: 'divine', day: 1, by: A, target: I, result: 'white' }] },
    }),
    user([co(H, 'seer', 2), divine(H, I, 'white', 2)]),
    user([rel(H, A, 'suspect', 1), rel(H, A, 'defend', 1), rel(H, A, 'suspect', 2)]),
    user([
      { kind: 'voteDeclare', day: 2, by: A, target: H },
      { kind: 'voteDeclare', day: 2, by: B, target: H },
    ]),
    user([r(H, G, 'suspect')]),
    user([r(H, G, 'defend')]),
    { self: D, intent: { category: 'powerPlay' }, events: { powerPlay: true } },
    { self: F, intent: { category: 'powerPlay' }, events: { powerPlay: true } },
    { self: G, intent: { category: 'powerPlay' }, events: { powerPlay: true } },
  ];
}

const SCENES: SituationCase[] = [
  // 役職 CO
  {
    self: A,
    day: 1,
    intent: {
      category: 'roleCo',
      claimRole: 'seer',
      result: { kind: 'divine', target: G, color: 'white' },
      target: G,
    },
  },
  {
    self: A,
    intent: {
      category: 'roleCo',
      claimRole: 'seer',
      result: { kind: 'divine', target: D, color: 'black' },
      target: D,
    },
  },
  { self: D, facts: [co(A, 'seer')], intent: { category: 'roleCo', claimRole: 'seer' } },
  {
    self: B,
    facts: [co(E, 'medium')],
    intent: {
      category: 'roleCo',
      claimRole: 'medium',
      result: { kind: 'medium', target: H, color: 'white' },
      target: H,
    },
  },
  { self: C, knowledge: guardK, intent: { category: 'roleCo', claimRole: 'knight' } },
  { self: F, intent: { category: 'roleCo' }, events: { finalDay: true } },
  { self: D, intent: { category: 'roleCo' }, events: { powerPlay: true } },
  { self: G, intent: { category: 'roleCo', utterance: 'coWithdraw' } },
  { self: C, intent: { category: 'roleCo', utterance: 'nonCo' } },
  { self: G, day: 1, intent: { category: 'roleCo' } },
  {
    self: G,
    facts: [{ kind: 'execute', day: 1, target: H }],
    intent: { category: 'roleCo' },
    events: { executed: H },
  },
  // 結果報告
  ...(['white', 'black'] as const).flatMap((color): SituationCase[] => [
    {
      self: A,
      facts: [
        co(A, 'seer'),
        divine(A, I, 'white'),
        co(E, 'seer'),
        divine(E, G, 'white'),
        rel(G, H, 'defend'),
        rel(B, G, 'suspect'),
        divine(A, F, 'black'),
      ],
      intent: {
        category: 'resultReport',
        utterance: 'divineReport',
        result: { kind: 'divine', target: G, color },
        target: G,
      },
    },
    {
      self: B,
      facts: [
        co(A, 'seer'),
        divine(A, H, 'black'),
        { kind: 'execute', day: 1, target: H },
        co(B, 'medium', 2),
      ],
      intent: {
        category: 'resultReport',
        utterance: 'mediumReport',
        result: { kind: 'medium', target: H, color },
        target: H,
      },
    },
  ]),
  {
    self: C,
    facts: [co(C, 'knight')],
    knowledge: guardK,
    intent: { category: 'resultReport', utterance: 'guardReport', target: G },
  },
  { self: C, facts: [co(C, 'knight')], intent: { category: 'resultReport', utterance: 'guardReport' } },
  {
    self: A,
    facts: [co(A, 'seer'), divine(A, D, 'black'), rel(G, D, 'defend', 1)],
    intent: {
      category: 'resultReport',
      utterance: 'divineReport',
      result: { kind: 'divine', target: G, color: 'white' },
      target: G,
    },
  },
  // 朝の反応
  { self: G, day: 1, intent: { category: 'morningReaction' } },
  { self: G, intent: { category: 'morningReaction' }, events: { peaceful: true, finalDay: true } },
  {
    self: G,
    facts: [co(A, 'seer'), divine(A, H, 'white'), rel(G, H, 'suspect', 1)],
    intent: { category: 'morningReaction' },
    events: { attacked: H },
  },
  { self: G, facts: [co(A, 'seer')], intent: { category: 'morningReaction' }, events: { attacked: A } },
  { self: G, facts: [co(B, 'medium')], intent: { category: 'morningReaction' }, events: { attacked: B } },
  { self: G, facts: [co(C, 'knight')], intent: { category: 'morningReaction' }, events: { attacked: C } },
  {
    self: D,
    facts: [{ kind: 'execute', day: 1, target: E }],
    intent: { category: 'morningReaction' },
    events: { executed: E },
  },
  {
    self: G,
    facts: [
      { kind: 'execute', day: 1, target: H },
      co(B, 'medium', 2),
      { kind: 'medium', day: 2, by: B, target: H, result: 'white' },
    ],
    intent: { category: 'morningReaction' },
    events: { executed: H },
  },
  {
    self: G,
    facts: [co(B, 'medium'), { kind: 'execute', day: 1, target: H }],
    intent: { category: 'morningReaction' },
    events: { executed: H },
  },
  {
    self: G,
    day: 4,
    facts: [H, I, A, C, B].map((target, i): Fact => ({
      kind: i % 2 ? 'attack' : 'execute',
      day: 1 + i,
      target,
    })),
    intent: { category: 'morningReaction' },
  },
  // 処刑反応・遺言・勝敗
  {
    self: G,
    facts: [co(A, 'seer'), divine(A, H, 'black')],
    intent: { category: 'executionReaction' },
    events: { executed: H, runoff: true },
  },
  { self: D, intent: { category: 'executionReaction' }, events: { executed: E } },
  { self: H, intent: { category: 'executionReaction' }, events: { executed: G } },
  { self: G, intent: { category: 'executionReaction' }, events: { executed: G, beingExecuted: true } },
  {
    self: H,
    facts: [
      { kind: 'execute', day: 1, target: G },
      co(B, 'medium', 2),
      { kind: 'medium', day: 2, by: B, target: G, result: 'white' },
    ],
    intent: { category: 'executionReaction' },
    events: { executed: G },
  },
  {
    self: G,
    facts: [{ kind: 'vote', day: 2, by: H, target: G, runoff: false }],
    intent: { category: 'lastWords' },
    events: { beingExecuted: true },
    you: H,
  },
  { self: D, intent: { category: 'lastWords' }, events: { beingExecuted: true } },
  { self: C, facts: [co(C, 'knight')], intent: { category: 'lastWords' }, events: { beingExecuted: true } },
  {
    self: A,
    facts: [co(A, 'seer'), divine(A, D, 'black')],
    intent: { category: 'lastWords' },
    events: { beingExecuted: true },
  },
  { self: G, intent: { category: 'gameEnd' }, events: { winner: 'village' }, you: H },
  {
    self: D,
    day: 5,
    facts: [A, B, C, G, H].map((target, i): Fact => ({
      kind: i % 2 ? 'attack' : 'execute',
      day: 1 + i,
      target,
    })),
    intent: { category: 'gameEnd' },
    events: { winner: 'wolf' },
  },
  { self: G, intent: { category: 'gameEnd' }, events: { winner: 'wolf' } },
  { self: D, intent: { category: 'gameEnd' }, events: { winner: 'village' } },
  // 投票宣言
  { self: G, facts: [co(A, 'seer'), divine(A, D, 'black')], intent: vote(D) },
  { self: G, phase: 'runoff', intent: vote(H), events: { finalDay: true } },
  {
    self: G,
    facts: [
      { kind: 'voteDeclare', day: 2, by: H, target: I },
      { kind: 'voteDeclare', day: 2, by: B, target: I },
      { kind: 'voteDeclare', day: 2, by: G, target: H },
    ],
    intent: vote(I),
  },
  { self: G, facts: [co(A, 'seer'), co(E, 'seer')], intent: vote(E) },
  { self: A, facts: [co(A, 'seer'), divine(A, H, 'white'), rel(I, H, 'suspect')], intent: vote(D) },
  // 進行提案・占い先希望
  { self: G, intent: { category: 'proposeProgress' } },
  { self: G, day: 1, intent: { category: 'proposeProgress' } },
  {
    self: G,
    facts: [co(A, 'seer'), divine(A, D, 'black')],
    intent: { category: 'proposeProgress' },
    events: { runoff: true },
  },
  {
    self: A,
    knowledge: { privateResults: [{ kind: 'divine', day: 1, by: A, target: G, result: 'white' }] },
    intent: { category: 'executionReaction' },
    events: { executed: G },
  },
  {
    self: G,
    facts: [
      co(A, 'seer'),
      divine(A, D, 'black'),
      co(E, 'seer'),
      divine(E, H, 'black'),
      rel(H, A, 'suspect'),
      ...[B, C, D, I, F].map((f) => rel(f, G, 'suspect')),
    ],
    intent: { category: 'proposeProgress' },
  },
  {
    self: A,
    facts: [co(A, 'seer')],
    knowledge: { privateResults: [{ kind: 'divine', day: 1, by: A, target: H, result: 'white' }] },
    intent: { category: 'proposeProgress' },
  },
  {
    self: G,
    facts: [
      co(A, 'seer'),
      co(E, 'seer'),
      divine(E, I, 'white'),
      rel(H, G, 'suspect'),
      { kind: 'relation', day: 1, from: B, to: F, type: 'defend' },
    ],
    intent: { category: 'requestTarget' },
  },
  {
    self: G,
    day: 3,
    facts: [
      { kind: 'talk', day: 2, by: H, mentions: [] },
      { kind: 'talk', day: 2, by: A, mentions: [B] },
      { kind: 'talk', day: 2, by: B, mentions: [A] },
    ],
    intent: { category: 'requestTarget' },
  },

  // 疑い（CPU-08。疑いの理由は見立ての根拠から）
  ...suspectScenes(),
  // 庇い
  {
    self: A,
    facts: [co(A, 'seer'), divine(A, H, 'white'), rel(I, H, 'suspect'), rel(B, H, 'suspect')],
    intent: { category: 'defend', target: H },
  },
  {
    self: G,
    day: 1,
    facts: [rel(H, G, 'defend', 1), rel(H, D, 'suspect', 1)],
    intent: { category: 'defend', target: H },
  },
  {
    self: G,
    facts: [
      { kind: 'execute', day: 1, target: H },
      rel(G, H, 'suspect', 1),
      co(B, 'medium', 2),
      { kind: 'medium', day: 2, by: B, target: H, result: 'white' },
    ],
    intent: { category: 'defend', target: H },
  },
  { self: D, facts: [rel(G, E, 'suspect')], intent: { category: 'defend', target: E } },
  { self: D, facts: [co(D, 'seer'), divine(D, G, 'white')], intent: { category: 'defend', target: G } },
  {
    self: A,
    knowledge: { privateResults: [{ kind: 'divine', day: 1, by: A, target: H, result: 'white' }] },
    intent: { category: 'defend', target: H },
  },
  {
    self: G,
    facts: [rel(H, I, 'suspect', 1), rel(H, I, 'defend', 2)],
    intent: { category: 'defend', target: H },
  },
  {
    self: A,
    facts: [co(A, 'seer'), divine(A, D, 'black'), rel(H, D, 'defend', 1), rel(D, H, 'defend', 1)],
    knowledge: { privateResults: [{ kind: 'divine', day: 1, by: A, target: D, result: 'black' }] },
    intent: { category: 'suspect', target: H },
  },
  {
    self: G,
    facts: [co(A, 'seer'), divine(A, D, 'black'), rel(H, D, 'suspect')],
    intent: { category: 'defend', target: H },
  },
  // 同調
  {
    self: G,
    facts: [rel(H, I, 'suspect'), { kind: 'voteDeclare', day: 2, by: H, target: I }],
    intent: { category: 'agree', target: H, target2: I },
  },
  {
    self: G,
    facts: [co(A, 'seer'), divine(A, I, 'black'), ...[B, C, D, E].map((f) => rel(f, I, 'suspect'))],
    intent: { category: 'agree', target: A, target2: I },
  },
  { self: G, intent: { category: 'agree', target: H, target2: I } },
  {
    self: G,
    day: 3,
    facts: [{ kind: 'execute', day: 1, target: B }],
    intent: { category: 'agree', target: H },
  },
  { self: G, intent: { category: 'agree', target: H }, you: H },
  { self: G, facts: [co(A, 'seer')], knowledge: {}, intent: { category: 'agree', target: H, target2: I } },

  // 公開の結果があるときだけの文（ADR 0024）
  {
    self: A,
    facts: [co(A, 'seer'), divine(A, H, 'white')],
    knowledge: { privateResults: [{ kind: 'divine', day: 1, by: A, target: H, result: 'white' }] },
    intent: { category: 'proposeProgress' },
  },
  {
    self: A,
    facts: [co(A, 'seer'), divine(A, H, 'white')],
    knowledge: { privateResults: [{ kind: 'divine', day: 1, by: A, target: H, result: 'white' }] },
    intent: { category: 'question', target: H },
  },
  {
    self: G,
    facts: [
      { kind: 'execute', day: 1, target: E },
      co(B, 'medium', 2),
      { kind: 'medium', day: 2, by: B, target: E, result: 'black' },
    ],
    intent: { category: 'morningReaction' },
    events: { executed: E, wolves: 2 },
  },

  // 質問・回答・反論（CPU-09）
  ...conversationScenes(),

  // 考察・まとめ・意見変更・保留（CPU-10）
  ...analysisScenes(),

  // ユーザーへの反応・雑談・パワープレイ（CPU-11）
  ...reactionScenes(),

  // 直前の発言への反応・占って知っていること（UX-15）
  { self: G, intent: { category: 'agree', target: H }, cue: { speaker: H, act: 'proposeProgress' } },
  { self: G, intent: { category: 'agree', target: H }, cue: { speaker: H, act: 'summarize' } },
  { self: G, facts: [rel(H, G, 'suspect')], intent: { category: 'question', target: H } },
  { self: G, facts: [rel(H, G, 'suspect')], intent: { category: 'object', target: H } },
  {
    self: A,
    facts: [co(A, 'seer'), divine(A, E, 'black'), { kind: 'execute', day: 1, target: E }],
    knowledge: { privateResults: [{ kind: 'divine', day: 1, by: A, target: E, result: 'black' }] },
    intent: { category: 'morningReaction' },
    events: { executed: E },
  },
  {
    self: G,
    facts: [
      co(A, 'seer'),
      co(B, 'medium'),
      divine(A, E, 'black'),
      { kind: 'execute', day: 1, target: E },
      { kind: 'medium', day: 2, by: B, target: E, result: 'black' },
    ],
    intent: { category: 'truthAnalysis' },
  },
];

describe('当てはまったセットを文にできる', () => {
  const fired = new Set<string>();
  it.each(SCENES.map((s, i) => [i, s] as const))('場面 %i', (_, scene) => {
    const { intent, candidates } = situationSetup(sets, scene);
    for (const c of candidates) {
      if (!c.fallback) fired.add(c.set.id);
      for (const personality of PERSONALITIES)
        for (const gender of ['male', 'female'] as const) {
          const line = chooseLine({ intent, candidates: [c], personality, gender, rng: testRng(1), nameOf });
          expect(line, `${c.set.id} ${personality}/${gender}`).toBeDefined();
          expect(line!.text, c.set.id).not.toMatch(/[{}]/);
          expect(line!.mentions, `${c.set.id} は自分の名前を言わない`).not.toContain(scene.self);
          for (const p of line!.mentions) expect(line!.text).toContain(nameOf(p));
        }
    }
  });
  it('登録した判定は、どれかの場面で一度は当てはまる', () => {
    const scoped = Object.keys(SITUATION_JUDGES);
    expect(scoped.filter((id) => !fired.has(id))).toEqual([]);
  });
});
