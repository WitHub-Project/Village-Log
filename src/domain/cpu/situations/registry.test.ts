import { describe, expect, it } from 'vitest';
import cpuLines from '../../../../content/cpu-lines.v2.json';
import type { CpuLinesContent } from '../../content';
import { initialKnowledge } from '../../gm/deal';
import { boardOf, firstPlayers, P, regulationOf } from '../../test-support/builders';
import { SPEC_FEATURE_MULTIPLIERS as R } from '../../test-support/rules';
import type { Fact, Knowledge, PlayerId, Role } from '../../types';
import { EMPTY_CONVERSATION } from '../conversation';
import type { CpuIntent } from '../intent';
import { cpuView } from '../view';
import { roleAllowed } from './helpers';
import { DEFAULT_SETS, SITUATION_JUDGES, situationCandidates, situationCoverage } from './registry';
import type { SituationEvents } from './types';

const sets = (cpuLines as CpuLinesContent).sets;
const byId = new Map(sets.map((s) => [s.id, s]));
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

function candidates(
  self: PlayerId,
  facts: Fact[],
  intent: Omit<CpuIntent, 'self' | 'mustSpeak'>,
  opts: {
    knowledge?: Partial<Knowledge>;
    events?: SituationEvents;
    day?: number;
    judges?: Record<string, never>;
  } = {},
) {
  const board = boardOf(players, [{ kind: 'phase', day: opts.day ?? 2, phase: 'day' }, ...facts]);
  const view = cpuView(board, nine, { ...known[self]!, ...opts.knowledge }, { features: R });
  return situationCandidates(
    {
      board,
      view,
      intent: { self, mustSpeak: true, ...intent },
      events: opts.events ?? {},
    },
    sets,
    ...(opts.judges ? [opts.judges] : []),
  );
}

describe('登録表', () => {
  it('登録したセットは実在し、既定のセットもカテゴリが合う', () => {
    for (const id of Object.keys(SITUATION_JUDGES)) expect(byId.has(id), id).toBe(true);
    for (const [category, ids] of Object.entries(DEFAULT_SETS))
      for (const id of ids) expect(byId.get(id)?.category, `${category}:${id}`).toBe(category);
  });
  it('網羅: 役職CO と結果報告は全セット登録済み', () => {
    const cov = Object.fromEntries(situationCoverage(sets).map((c) => [c.category, c]));
    expect(cov.roleCo).toMatchObject({ total: 16, registered: 16, unregistered: [] });
    expect(cov.resultReport).toMatchObject({ total: 16, registered: 16 });
    expect(situationCoverage(sets).reduce((n, c) => n + c.total, 0)).toBe(300);
  });
});

describe('使える役職（付録B.2）', () => {
  it.each([
    [{}, 'villager', undefined, true],
    [{ actingAs: 'seer' as const }, 'seer', 'seer' as const, true],
    [{ actingAs: 'seer' as const }, 'werewolf', 'seer' as const, true],
    [{ actingAs: 'seer' as const }, 'seer', undefined, false],
    [{ actingAs: 'seer' as const, fakeOnly: true }, 'seer', 'seer' as const, false],
    [{ actingAs: 'seer' as const, fakeOnly: true }, 'madman', 'seer' as const, true],
    [{ trueRoles: ['werewolf' as const, 'madman' as const] }, 'madman', undefined, true],
    [{ trueRoles: ['werewolf' as const] }, 'villager', undefined, false],
    [{ notActingAs: 'seer' as const }, 'seer', 'seer' as const, false],
    [{ notActingAs: 'seer' as const }, 'villager', undefined, true],
  ])('%j / 本当は %s・名乗り %s → %s', (filter, role, claimed, ok) => {
    expect(roleAllowed(filter, role as Role, claimed)).toBe(ok);
  });
});

describe('状況の候補', () => {
  it('初日に占い師 CO して白を言う → 「占い師CO・初日白」が最も強い', () => {
    const c = candidates(
      A,
      [],
      {
        category: 'roleCo',
        utterance: 'co',
        claimRole: 'seer',
        result: { kind: 'divine', target: G, color: 'white' },
        target: G,
      },
      { day: 1 },
    );
    expect(c[0]!.set.id).toBe('L-015');
    expect(c[0]!.fallback).toBe(false);
  });
  it('対抗がいる占い師 CO → 「対抗が出た後のCO」に対抗が差し込まれる', () => {
    const c = candidates(D, [{ kind: 'co', day: 1, by: A, role: 'seer' }], {
      category: 'roleCo',
      utterance: 'co',
      claimRole: 'seer',
    });
    expect(c.find((x) => x.set.id === 'L-017')?.match.target).toBe(A);
  });
  it('霊能黒で、同じ人に黒を出した占い師がいる → 「霊能黒（黒を出した占い師がいる）」', () => {
    const facts: Fact[] = [
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'divine', day: 1, by: A, target: D, result: 'black' },
      { kind: 'execute', day: 1, target: D },
      { kind: 'co', day: 2, by: B, role: 'medium' },
    ];
    const c = candidates(B, facts, {
      category: 'resultReport',
      utterance: 'mediumReport',
      result: { kind: 'medium', target: D, color: 'black' },
      target: D,
    });
    expect(c[0]).toMatchObject({ set: { id: 'L-044' }, match: { target2: A } });
  });
  it('名乗っていない役職のセットは使わない（村人は占い結果のセットを使えない）', () => {
    const c = candidates(G, [], {
      category: 'resultReport',
      utterance: 'divineReport',
      result: { kind: 'divine', target: H, color: 'white' },
    });
    expect(c.every((x) => !x.set.roles.actingAs)).toBe(true);
  });
  it('当てはまる判定がなければ、カテゴリの既定のセットで埋める', () => {
    const c = candidates(G, [], { category: 'chat', utterance: 'chat' }, { judges: {} });
    expect(c).toEqual([{ set: byId.get('L-254'), match: { strength: 0.1 }, fallback: true }]);
    const obj = candidates(G, [], { category: 'object', utterance: 'object', target: H }, { judges: {} });
    expect(obj[0]!.set.id).toBe('L-110');
  });
});

describe('「まだ考えを聞いていない」と言ってよい相手（CPU-17）', () => {
  const talk = (day: number): Fact => ({ kind: 'talk', day, by: H, mentions: [] });
  const heardOf = (facts: Fact[], opined: PlayerId[] = []) =>
    candidates(
      G,
      [talk(1), talk(1), ...facts],
      { category: 'suspect', utterance: 'suspect', target: H },
      { events: { conversation: { ...EMPTY_CONVERSATION, opined: new Set(opined) } } },
    ).some((c) => c.set.id === 'L-084');
  it('話してはいるが、考えを言っていない人だけ', () => {
    expect(heardOf([])).toBe(true);
    expect(heardOf([], [H])).toBe(false);
  });
  it.each([
    ['疑った', { kind: 'relation', day: 1, from: H, to: A, type: 'suspect' }],
    ['庇った', { kind: 'relation', day: 1, from: H, to: A, type: 'defend' }],
  ] as [string, Fact][])('%sことがある人には言わない', (_, fact) => {
    expect(heardOf([fact])).toBe(false);
  });
});

describe('騙りの CO と結果（CPU-06）', () => {
  it('人狼の騙り占い師も「占い師CO・初日白」を使え、偽の黒は「占い黒」のセット', () => {
    const co = candidates(
      D,
      [],
      {
        category: 'roleCo',
        utterance: 'co',
        claimRole: 'seer',
        result: { kind: 'divine', target: G, color: 'white' },
        target: G,
      },
      { day: 1 },
    );
    expect(co[0]!.set.id).toBe('L-015');
    const black = candidates(F, [{ kind: 'co', day: 1, by: F, role: 'seer' }], {
      category: 'resultReport',
      utterance: 'divineReport',
      result: { kind: 'divine', target: G, color: 'black' },
      target: G,
    });
    expect(black.map((c) => c.set.id)).toContain('L-036');
    expect(black.map((c) => c.set.id)).toContain('L-040');
  });
  it('騎士の CO（吊られそう）と、狂人・人狼の終盤 CO', () => {
    expect(candidates(C, [], { category: 'roleCo', utterance: 'co', claimRole: 'knight' })[0]!.set.id).toBe(
      'L-021',
    );
    expect(
      candidates(F, [], { category: 'roleCo', utterance: 'co' }, { events: { finalDay: true } }).map(
        (c) => c.set.id,
      ),
    ).toContain('L-023');
    expect(
      candidates(D, [], { category: 'roleCo', utterance: 'co' }, { events: { powerPlay: true } })[0]!.set.id,
    ).toBe('L-024');
  });
  it('CO 撤回と非 CO', () => {
    expect(candidates(G, [], { category: 'roleCo', utterance: 'coWithdraw' })[0]!.set.id).toBe('L-025');
    expect(candidates(C, [], { category: 'roleCo', utterance: 'nonCo' })[0]!.set.id).toBe('L-026');
    expect(candidates(C, [], { category: 'roleCo', utterance: 'nonCo' }).map((c) => c.set.id)).toContain(
      'L-027',
    );
  });
});
