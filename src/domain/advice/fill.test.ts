import { describe, expect, it } from 'vitest';
import advicesJson from '../../../content/advices.v1.json';
import type { AdvicesContent } from '../content';
import { adviceInput, type AdviceCase } from '../test-support/advice';
import { P } from '../test-support/builders';
import type { Color, Fact, PlayerId, RelationType, Role } from '../types';
import { fillAdvice, slotKind, SLOT_RESOLVERS, UNFILLABLE_SLOTS, usableFor, type FillContext } from './fill';

const content = advicesJson as unknown as AdvicesContent;
const { A, B, C, D, E, F, G, H, I } = P;
const NAMES: Record<PlayerId, string> = {
  [A]: 'アリス',
  [B]: 'ユウマ',
  [C]: 'ハナ',
  [D]: 'タク',
  [E]: 'レン',
  [F]: 'ミオ',
  [G]: 'あなた',
  [H]: 'ケイ',
  [I]: 'ルイ',
};
const ctx = (c: AdviceCase): FillContext => ({ input: adviceInput(c), nameOf: (p) => NAMES[p] ?? p });
const resolve = (slot: string, c: AdviceCase) => SLOT_RESOLVERS[slot]!(ctx(c));
const co = (by: PlayerId, role: Role, day = 1): Fact => ({ kind: 'co', day, by, role });
const div = (by: PlayerId, target: PlayerId, result: Color, day = 1) =>
  ({ kind: 'divine', day, by, target, result }) as const;
const med = (by: PlayerId, target: PlayerId, result: Color, day = 2) =>
  ({ kind: 'medium', day, by, target, result }) as const;
const rel = (from: PlayerId, to: PlayerId, type: RelationType, day = 2): Fact => ({
  kind: 'relation',
  day,
  from,
  to,
  type,
});
const vd = (by: PlayerId, target: PlayerId, day = 2): Fact => ({ kind: 'voteDeclare', day, by, target });
const die = (kind: 'execute' | 'attack', target: PlayerId, day: number): Fact => ({ kind, day, target });

describe('差し込み欄の分類（ADV-06）', () => {
  const slots = [...new Set(content.advices.flatMap((a) => a.slots))].sort();

  it('配信データの59種すべてが分類済み（埋められる47種・埋められない12種）', () => {
    expect(slots).toHaveLength(59);
    expect(slots.filter((s) => slotKind(s) === undefined)).toEqual([]);
    expect(slots.filter((s) => slotKind(s) === 'fillable')).toHaveLength(47);
    expect(slots.filter((s) => slotKind(s) === 'unfillable')).toHaveLength(UNFILLABLE_SLOTS.length);
    expect(Object.keys(SLOT_RESOLVERS).sort()).toEqual(slots.filter((s) => slotKind(s) === 'fillable'));
  });
});

describe('差し込み欄の解決（ADV-06）', () => {
  it('CO・結果から占い師・霊能者・対抗・白先・黒先を埋める', () => {
    const facts = [
      co(A, 'seer'),
      co(F, 'seer'),
      co(B, 'medium'),
      div(A, H, 'white'),
      div(F, I, 'white'),
      div(F, G, 'black'),
    ];
    expect(resolve('占い師A', { you: G, facts })).toBe('アリス');
    expect(resolve('占い師B', { you: G, facts })).toBe('ミオ');
    expect(resolve('霊能A', { you: G, facts })).toBe('ユウマ');
    expect(resolve('霊能B', { you: G, facts })).toBeUndefined();
    expect(resolve('対抗', { you: G, facts })).toBe('ミオ');
    expect(resolve('対抗', { you: A, facts })).toBe('ミオ');
    expect(resolve('対抗白先', { you: A, facts })).toBe('ルイ');
    expect(resolve('白先', { you: G, facts })).toBe('ルイ');
    // あなた自身の名前は入れない（あなたが言う文。差し込みなしの文になる）
    expect(resolve('黒先', { you: G, facts })).toBeUndefined();
    expect(resolve('黒先', { you: H, facts })).toBe('あなた');
    // 占い師は自分の結果を使う
    expect(resolve('白先', { you: A, facts, knowledge: { privateResults: [div(A, H, 'white')] } })).toBe(
      'ケイ',
    );
    expect(resolve('黒先', { you: A, facts, knowledge: { privateResults: [div(A, D, 'black')] } })).toBe(
      'タク',
    );
    expect(
      resolve('白一覧', {
        you: A,
        knowledge: { privateResults: [div(A, H, 'white'), div(A, I, 'white', 2)] },
      }),
    ).toBe('ケイさん、ルイさん');
  });

  it('自分の結果の色と占い先、霊能の色', () => {
    expect(resolve('色', { you: A, knowledge: { privateResults: [div(A, D, 'black')] } })).toBe('黒');
    expect(resolve('占い先', { you: A, knowledge: { privateResults: [div(A, D, 'black')] } })).toBe('タク');
    expect(resolve('色', { you: B, knowledge: { privateResults: [med(B, H, 'white')] } })).toBe('白');
    expect(resolve('色', { you: G })).toBeUndefined();
    // 村人の占い先の希望: まだ占われていない、CO していない疑わしい人
    const v = resolve('占い先', { you: G, facts: [co(A, 'seer'), div(A, D, 'white')] });
    expect(v).toBeDefined();
    expect(['アリス', 'タク']).not.toContain(v);
  });

  it('死亡・発言・関係から埋める', () => {
    const facts: Fact[] = [
      die('execute', H, 1),
      die('attack', C, 2),
      rel(D, G, 'suspect'),
      rel(E, F, 'suspect'),
      rel(E, F, 'defend'),
      rel(A, G, 'question'),
    ];
    expect(resolve('処刑者', { you: G, facts })).toBe('ケイ');
    expect(resolve('襲撃された人', { you: G, facts })).toBe('ハナ');
    expect(resolve('自分を疑う人', { you: G, facts })).toBe('タク');
    expect(resolve('意見を変えた人', { you: G, facts })).toBe('レン');
    expect(resolve('矛盾した人', { you: G, facts })).toBe('レン');
    expect(resolve('別の人', { you: G, facts })).not.toBe('アリス');
    expect(resolve('生存者数', { you: G, facts })).toBe('7');
    expect(resolve('吊り数', { you: G, facts })).toBe('3');
    expect(resolve('残り人狼数', { you: G, facts })).toBe('2');
    expect(resolve('余裕', { you: G, facts })).toBe('1');
    expect(resolve('初期人狼数', { you: G })).toBe('2');
    expect(resolve('確定黒数', { you: G })).toBe('0');
    expect(resolve('生存者', { you: G, facts })).toBe(
      'アリスさん、ユウマさん、タクさん、レンさん、ミオさん、ルイさん',
    );
    expect(resolve('次の人', { you: G, facts })).toBe('ルイ');
  });

  it('投票宣言と違う投票（宣言違反者・宣言先・実際の投票先・仲間候補）と誘導者', () => {
    const facts: Fact[] = [vd(H, D), { kind: 'vote', day: 2, by: H, target: I, runoff: false }];
    expect(resolve('宣言違反者', { you: G, facts })).toBe('ケイ');
    expect(resolve('宣言先', { you: G, facts })).toBe('タク');
    expect(resolve('実際の投票先', { you: G, facts })).toBe('ルイ');
    expect(resolve('仲間候補', { you: G, facts })).toBe('タク');
    expect(resolve('宣言違反者', { you: G })).toBeUndefined();
    expect(resolve('誘導者', { you: G, phase: 'vote', facts: [vd(A, G), vd(B, G), vd(C, D)] })).toBe(
      'アリス',
    );
    const cand = { you: G, facts: [vd(A, D), vd(B, D), vd(C, E)] };
    expect([resolve('候補A', cand), resolve('候補B', cand)]).toEqual(['タク', 'レン']);
  });

  it('占いと霊能の食い違い（C22）は、その組で埋める', () => {
    const facts = [
      co(A, 'seer'),
      div(A, H, 'black'),
      die('execute', H, 1),
      co(B, 'medium'),
      med(B, H, 'white'),
    ];
    const c = { you: G, facts };
    expect(['占い師A', '処刑者', '占い色', '霊能A', '霊能色'].map((s) => resolve(s, c))).toEqual([
      'アリス',
      'ケイ',
      '黒',
      'ユウマ',
      '白',
    ]);
    expect(resolve('占い色', { you: G })).toBeUndefined();
  });

  it('ローラーの役職と人数・偽物候補・ライン・仲間・無口な人・護衛履歴・確定情報', () => {
    const three = [co(A, 'seer'), co(F, 'seer'), co(D, 'seer')];
    expect(resolve('役職', { you: G, facts: three })).toBe('占い師');
    expect(resolve('人数', { you: G, facts: three })).toBe('3');
    expect(resolve('役職', { you: G })).toBeUndefined();
    expect(resolve('偽物候補', { you: G, facts: three })).toBeDefined();
    expect(resolve('偽物候補', { you: G, facts: [co(A, 'seer')] })).toBeUndefined();
    const line = [rel(D, E, 'defend'), rel(E, D, 'defend')];
    expect([
      resolve('ライン相手A', { you: G, facts: line }),
      resolve('ライン相手B', { you: G, facts: line }),
    ]).toEqual(['タク', 'レン']);
    expect(resolve('仲間', { you: D })).toBe('レン');
    expect(resolve('仲間', { you: D, facts: [die('execute', E, 1)] })).toBeUndefined();
    const talks: Fact[] = [A, B, C, D, E, F, G, H].flatMap((p) =>
      Array.from({ length: 4 }, () => ({ kind: 'talk', day: 2, by: p, mentions: [] })),
    );
    expect(resolve('無口な人', { you: G, facts: talks })).toBe('ルイ');
    expect(
      resolve('無口な人', {
        you: G,
        facts: [
          ...talks,
          ...talks.filter((t) => 'by' in t && t.by === A).map((t) => ({ ...t, by: I }) as Fact),
        ],
      }),
    ).toBeUndefined();
    expect(
      resolve('護衛履歴', {
        you: C,
        knowledge: { privateResults: [{ kind: 'guard', day: 2, by: C, target: A }] },
      }),
    ).toBe('アリスさん');
    expect(resolve('確定情報', { you: G })).toBeUndefined();
    expect(resolve('確定情報', { you: A, knowledge: { privateResults: [div(A, D, 'black')] } })).toBe(
      'タクさん（黒）',
    );
    expect(resolve('グレー一覧', { you: G, facts: [co(A, 'seer'), div(A, H, 'white')] })).toBe(
      'ユウマさん、ハナさん、タクさん、レンさん、ミオさん、ルイさん',
    );
  });

  it('人狼は村人としての見立てで話す（仲間を名指しせず、仲間を黒と言わない）', () => {
    const c = { you: D, facts: [co(A, 'seer'), div(A, H, 'black', 2)] };
    // 村人と同じく、黒を出されたケイを疑う
    expect(resolve('疑い先', c)).toBe('ケイ');
    expect(resolve('疑い先', { you: G, facts: c.facts })).toBe('ケイ');
    expect(resolve('次の候補', c)).not.toBe('タク');
    expect(resolve('白い人', c)).not.toBe('タク');
    // 本当の見立てなら「レンさん（黒）」になってしまう
    expect(resolve('確定情報', { you: D })).toBeUndefined();
    expect(resolve('確定情報', { you: E })).toBeUndefined();
  });

  it('人狼の見立ての欄（確定情報・疑い先・次の候補）は、仲間を知らない見立てで埋まる（どの盤面でも）', () => {
    const boards: Fact[][] = [
      [],
      [co(A, 'seer'), div(A, H, 'black')],
      [co(A, 'seer'), co(F, 'seer'), div(F, I, 'white'), rel(G, E, 'suspect'), rel(H, D, 'suspect')],
      [co(B, 'medium'), die('execute', H, 1), med(B, H, 'white'), rel(E, D, 'defend'), rel(D, E, 'defend')],
    ];
    for (const facts of boards)
      for (const [you, mate] of [
        [D, 'レン'],
        [E, 'タク'],
      ] as const) {
        const c = ctx({ you, facts });
        // 公開の情報で黒と分かっていなければ、仲間を「確定」と言わない
        expect(SLOT_RESOLVERS['確定情報']!(c) ?? '').not.toContain(`${mate}さん（黒）`);
        // 見立ては仲間を知らない（人狼度は仲間も他の人と同じく推測のまま）
        const mateId = you === D ? E : D;
        expect(c.input.inference.players[mateId]?.status).toBe('estimate');
      }
  });
});

describe('使わない条件と、差し込みなしの文（ADV-06）', () => {
  const base = {
    text: '{対抗}さんを見ましょう',
    plainText: '対抗を見ましょう',
    slots: ['対抗'],
    conditions: {},
  };

  it('埋まれば差し込み、埋まらなければ差し込みなしの文、それもなければ外す', () => {
    expect(fillAdvice(base, ctx({ you: G, facts: [co(A, 'seer'), co(F, 'seer')] }))).toEqual({
      text: 'ミオさんを見ましょう',
      plain: false,
      values: { 対抗: 'ミオ' },
    });
    expect(fillAdvice(base, ctx({ you: G }))).toEqual({ text: '対抗を見ましょう', plain: true, values: {} });
    expect(fillAdvice({ text: base.text, slots: base.slots, conditions: {} }, ctx({ you: G }))).toBeNull();
    expect(fillAdvice({ ...base, conditions: { hideIfUnfilled: true } }, ctx({ you: G }))).toBeNull();
    // 埋められない欄だけの文は、差し込みなしの文になる
    expect(
      fillAdvice(
        { text: '{理由}です', plainText: '理由があります', slots: ['理由'], conditions: {} },
        ctx({ you: G }),
      )?.plain,
    ).toBe(true);
    // 欄がない文はそのまま
    expect(fillAdvice({ text: '落ち着きましょう', slots: [], conditions: {} }, ctx({ you: G }))?.text).toBe(
      '落ち着きましょう',
    );
  });

  it('自分の役職の条件（だけ使う・使わない）', () => {
    const input = adviceInput({ you: D });
    expect(usableFor({ conditions: { requireSelfRole: 'werewolf' } }, input)).toBe(true);
    expect(usableFor({ conditions: { requireSelfRole: 'seer' } }, input)).toBe(false);
    expect(usableFor({ conditions: { excludeSelfRoles: ['werewolf', 'madman'] } }, input)).toBe(false);
    expect(fillAdvice({ ...base, conditions: { requireSelfRole: 'seer' } }, ctx({ you: D }))).toBeNull();
  });

  it('配信データの603文: 典型の盤面で、外れるのは「表示しない」と役職の条件のものだけ', () => {
    const facts: Fact[] = [
      co(A, 'seer'),
      co(F, 'seer'),
      co(B, 'medium'),
      div(A, H, 'black'),
      div(F, I, 'white'),
      die('execute', H, 1),
      med(B, H, 'white'),
      die('attack', C, 2),
      rel(D, G, 'suspect'),
      rel(E, F, 'suspect'),
      rel(E, F, 'defend'),
      vd(I, D),
      { kind: 'vote', day: 2, by: I, target: E, runoff: false },
    ];
    let shown = 0;
    for (const you of [A, B, C, D, F, G]) {
      const c = ctx({ you, facts });
      for (const a of content.advices) {
        const r = fillAdvice(a, c);
        if (r === null) {
          expect(!usableFor(a, c.input) || a.conditions.hideIfUnfilled || !a.plainText, a.id).toBe(true);
          continue;
        }
        shown++;
        expect(r.text, a.id).not.toMatch(/[{}]/);
      }
    }
    expect(shown).toBeGreaterThan(600);
  });
});
