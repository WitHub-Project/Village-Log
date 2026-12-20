import { describe, expect, it } from 'vitest';
import type { ContradictionId } from '../content';
import { boardOf, firstPlayers, P, regulationOf } from '../test-support/builders';
import { SPEC_CONTRADICTIONS as CFG } from '../test-support/rules';
import { EMPTY_KNOWLEDGE, type Fact, type Knowledge, type PlayerId } from '../types';
import { detectContradictions, formatFinding, isRuleEnabled, type Finding } from './contradictions';
import { infer } from './enumerate';

const { A, B, C, D, E, F, G, H, I } = P;
const nine = regulationOf(
  { werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 },
  { id: 'nine' },
);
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

function detect(
  facts: Fact[],
  opts: { knowledge?: Knowledge; n?: number; withInference?: boolean } = {},
): Finding[] {
  const board = boardOf(firstPlayers(opts.n ?? 9), facts);
  const knowledge = opts.knowledge ?? EMPTY_KNOWLEDGE;
  return detectContradictions({
    board,
    regulation: nine,
    config: CFG,
    knowledge,
    ...(opts.withInference ? { inference: infer(board, knowledge, nine) } : {}),
  });
}
const ids = (fs: Finding[], id: ContradictionId) => fs.filter((f) => f.id === id);

describe('矛盾検知（仕様 5.3）', () => {
  it('C-01 同じ役職の CO が役職数より多い（注意）', () => {
    expect(ids(detect([co(A, 'seer'), co(B, 'seer')]), 'C-01')).toEqual([
      { id: 'C-01', severity: 'caution', players: [A, B], params: { role: 'seer', count: 2 } },
    ]);
    expect(ids(detect([co(A, 'seer'), co(B, 'medium')]), 'C-01')).toEqual([]);
  });
  it('C-02 人狼陣営より多い人が騙っている（確定）', () => {
    const many = [
      co(A, 'seer'),
      co(B, 'seer'),
      co(C, 'seer'),
      co(D, 'medium'),
      co(E, 'medium'),
      co(F, 'medium'),
    ];
    expect(ids(detect(many), 'C-02')).toMatchObject([{ severity: 'definite', params: { count: 4 } }]);
    expect(
      ids(detect([co(A, 'seer'), co(B, 'seer'), co(C, 'seer'), co(D, 'medium'), co(E, 'medium')]), 'C-02'),
    ).toEqual([]);
  });
  it('C-02 内訳が0件のときも（確定）', () => {
    expect(
      ids(
        detect([co(A, 'seer'), divine(A, B, 'black'), { kind: 'attack', day: 2, target: B }], {
          knowledge: { self: A, role: 'seer', privateResults: [] },
          withInference: true,
        }),
        'C-02',
      ),
    ).toHaveLength(1);
  });
  it('C-03 同じ占い師が同じ人に白と黒（確定）', () => {
    expect(ids(detect([co(A, 'seer'), divine(A, C, 'white', 1), divine(A, C, 'black', 2)]), 'C-03')).toEqual([
      { id: 'C-03', severity: 'definite', players: [A, C], params: { A: C, B: A } },
    ]);
    expect(
      ids(detect([co(A, 'seer'), co(B, 'seer'), divine(A, C, 'white'), divine(B, C, 'black')]), 'C-03'),
    ).toEqual([]);
  });
  it('C-04 襲撃された人に黒を出した占い師は偽物（確定）', () => {
    expect(
      ids(detect([co(A, 'seer'), divine(A, C, 'black'), { kind: 'attack', day: 2, target: C }]), 'C-04'),
    ).toEqual([{ id: 'C-04', severity: 'definite', players: [A, C], params: { A: C, B: A } }]);
    expect(
      ids(detect([co(A, 'seer'), divine(A, C, 'white'), { kind: 'attack', day: 2, target: C }]), 'C-04'),
    ).toEqual([]);
  });
  it('C-05 自分だけが知る情報と合わない（確定）', () => {
    const seer: Knowledge = { self: A, role: 'seer', privateResults: [] };
    expect(ids(detect([co(A, 'seer'), co(B, 'seer')], { knowledge: seer }), 'C-05')).toEqual([
      { id: 'C-05', severity: 'definite', players: [B], params: { A: B, role: 'seer' } },
    ]);
    const villager: Knowledge = { self: D, role: 'villager', privateResults: [] };
    expect(
      ids(detect([co(B, 'seer'), divine(B, D, 'black')], { knowledge: villager }), 'C-05').map(
        (f) => f.params.A,
      ),
    ).toEqual([B]);
    const wolf: Knowledge = { self: E, role: 'werewolf', wolfMates: [F], privateResults: [] };
    expect(
      ids(
        detect([co(B, 'seer'), divine(B, F, 'white'), co(C, 'seer'), divine(C, F, 'black')], {
          knowledge: wolf,
        }),
        'C-05',
      ).map((f) => f.params.A),
    ).toEqual([B]);
    expect(ids(detect([co(B, 'seer'), divine(B, D, 'white')], { knowledge: villager }), 'C-05')).toEqual([]);
    expect(ids(detect([co(A, 'seer'), co(B, 'seer')]), 'C-05')).toEqual([]);
  });
  it('C-05 内訳から導く確定（本物である内訳が残らない CO 者）', () => {
    // A が本物の占い師だと、黒を出した C が襲撃されていて矛盾する → A は偽物（C-04 でも出る）。B は内訳から偽物とは言えない
    const fs = detect(
      [co(A, 'seer'), co(B, 'seer'), divine(A, C, 'black'), { kind: 'attack', day: 2, target: C }],
      { withInference: true },
    );
    expect(ids(fs, 'C-04').map((f) => f.params.B)).toEqual([A]);
    expect(ids(fs, 'C-05')).toEqual([]);
    // 霊能者が自分で、霊能 CO が他に2人: 内訳から C・D のどちらも本物ではない
    const me: Knowledge = { self: H, role: 'medium', privateResults: [] };
    const fs2 = detect([co(C, 'medium'), co(D, 'medium')], { knowledge: me, withInference: true });
    expect(
      ids(fs2, 'C-05')
        .map((f) => f.params.A)
        .sort(),
    ).toEqual([C, D]);
  });
  it('C-06 白を出した相手を同じ占い師が疑う（注意）', () => {
    expect(
      ids(
        detect([
          co(A, 'seer'),
          divine(A, C, 'white', 1),
          { kind: 'relation', day: 2, from: A, to: C, type: 'suspect' },
        ]),
        'C-06',
      ),
    ).toEqual([{ id: 'C-06', severity: 'caution', players: [A, C], params: { A: C, B: A } }]);
    expect(
      ids(
        detect([
          co(A, 'seer'),
          divine(A, C, 'white', 2),
          { kind: 'relation', day: 1, from: A, to: C, type: 'suspect' },
        ]),
        'C-06',
      ),
    ).toEqual([]);
  });
  it('C-07 宣言と実際の投票が違う（注意）', () => {
    const facts: Fact[] = [
      { kind: 'voteDeclare', day: 1, by: A, target: B },
      { kind: 'vote', day: 1, by: A, target: C, runoff: false },
      { kind: 'voteDeclare', day: 1, by: D, target: B },
      { kind: 'vote', day: 1, by: D, target: B, runoff: false },
    ];
    expect(ids(detect(facts), 'C-07')).toEqual([
      { id: 'C-07', severity: 'caution', players: [A], params: { A, B: C } },
    ]);
  });
  it('C-08 反対の主張に変えた（注意）', () => {
    const fs = detect([
      { kind: 'relation', day: 1, from: F, to: G, type: 'defend' },
      { kind: 'relation', day: 2, from: F, to: G, type: 'suspect' },
    ]);
    expect(ids(fs, 'C-08')).toEqual([
      {
        id: 'C-08',
        severity: 'caution',
        players: [F, G],
        params: { A: F, B: G, before: 'positive', after: 'negative' },
      },
    ]);
    expect(ids(detect([{ kind: 'relation', day: 1, from: F, to: G, type: 'defend' }]), 'C-08')).toEqual([]);
  });
  it('C-09 霊能結果と占い結果の食い違い（注意）', () => {
    const base: Fact[] = [
      co(A, 'seer'),
      divine(A, C, 'black'),
      { kind: 'execute', day: 1, target: C },
      co(B, 'medium', 2),
    ];
    expect(
      ids(detect([...base, { kind: 'medium', day: 2, by: B, target: C, result: 'white' }]), 'C-09'),
    ).toEqual([{ id: 'C-09', severity: 'caution', players: [B, A, C], params: { A: C, B: A } }]);
    expect(
      ids(detect([...base, { kind: 'medium', day: 2, by: B, target: C, result: 'black' }]), 'C-09'),
    ).toEqual([]);
  });
  it('C-10 今日の処刑を間違えると負ける（注意）', () => {
    // 9人村: 5人生存・人狼2 → 最終日
    const deaths: Fact[] = [A, B, C, D].map((target, i) => ({
      kind: i % 2 ? 'attack' : 'execute',
      day: 1 + Math.floor(i / 2),
      target,
    }));
    expect(ids(detect(deaths), 'C-10')).toEqual([
      { id: 'C-10', severity: 'caution', players: [], params: { count: 5 } },
    ]);
    expect(ids(detect(deaths.slice(0, 2)), 'C-10')).toEqual([]);
  });
});

describe('設定', () => {
  it('レギュレーションごとに無効にできる', () => {
    const cfg = {
      ...CFG,
      'C-04': { ...CFG['C-04'], disabledFor: ['nine'] },
      'C-01': { ...CFG['C-01'], enabled: false },
    };
    expect(isRuleEnabled(cfg, 'C-04', nine)).toBe(false);
    expect(isRuleEnabled(cfg, 'C-04', { ...nine, id: 'twelve' })).toBe(true);
    const board = boardOf(firstPlayers(9), [
      co(A, 'seer'),
      co(I, 'seer'),
      divine(A, C, 'black'),
      { kind: 'attack', day: 2, target: C },
    ]);
    const fs = detectContradictions({ board, regulation: nine, config: cfg });
    expect(fs.map((f) => f.id)).toEqual([]);
  });
  it('確定を先に、番号順に並べる', () => {
    const fs = detect([
      co(A, 'seer'),
      co(B, 'seer'),
      divine(A, C, 'black'),
      { kind: 'attack', day: 2, target: C },
    ]);
    expect(fs.map((f) => `${f.severity}:${f.id}`)).toEqual(['definite:C-04', 'caution:C-01']);
  });
  it('表示文を作る', () => {
    const name = (p: PlayerId) => ({ [A]: 'アリス', [B]: 'ボブ', [F]: 'フミ', [G]: 'ゴロウ' })[p] ?? p;
    expect(
      formatFinding(
        { id: 'C-01', severity: 'caution', players: [], params: { role: 'seer', count: 2 } },
        CFG['C-01'].message,
        name,
      ),
    ).toBe('占い師COが2人。どちらかは役職を騙っている');
    expect(
      formatFinding(
        { id: 'C-04', severity: 'definite', players: [], params: { A: B, B: A } },
        CFG['C-04'].message,
        name,
      ),
    ).toBe('襲撃されたボブさんに黒を出したアリスさんは偽物');
    expect(
      formatFinding(
        {
          id: 'C-08',
          severity: 'caution',
          players: [],
          params: { A: F, B: G, before: 'positive', after: 'negative' },
        },
        CFG['C-08'].message,
        name,
      ),
    ).toBe('フミさんが「ゴロウさん白い」から「怪しい」に変更');
  });
});
