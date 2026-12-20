import { describe, expect, it } from 'vitest';
import cpuLines from '../../../../content/cpu-lines.v2.json';
import type { CpuLinesContent } from '../../content';
import { initialKnowledge } from '../../gm/deal';
import { boardOf, firstPlayers, P, regulationOf } from '../../test-support/builders';
import { SPEC_FEATURE_MULTIPLIERS as R } from '../../test-support/rules';
import type { Fact, Knowledge, PlayerId, Role } from '../../types';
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
  intent: Omit<CpuIntent, 'self' | 'speak' | 'mustSpeak' | 'priority'>,
  opts: { knowledge?: Partial<Knowledge>; events?: SituationEvents; day?: number } = {},
) {
  const board = boardOf(players, [{ kind: 'phase', day: opts.day ?? 2, phase: 'day' }, ...facts]);
  const view = cpuView(board, nine, { ...known[self]!, ...opts.knowledge }, { features: R });
  return situationCandidates(
    {
      board,
      view,
      intent: { self, speak: true, mustSpeak: true, priority: 4, ...intent },
      events: opts.events ?? {},
    },
    sets,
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
    expect(c.find((x) => x.set.id === 'L-017')?.match.target2).toBe(A);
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
    const c = candidates(G, [], { category: 'chat', utterance: 'chat' });
    expect(c).toEqual([{ set: byId.get('L-254'), match: { strength: 0.1 }, fallback: true }]);
    const obj = candidates(G, [], { category: 'object', utterance: 'object', target: H });
    expect(obj[0]!.set.id).toBe('L-110');
  });
});
