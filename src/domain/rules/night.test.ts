import { describe, expect, it } from 'vitest';
import { P, regulationOf } from '../test-support/builders';
import type { NightAction, PlayerId, Role } from '../types';
import { requiredNightActions, resolveNight, validateNightAction, type NightContext } from './night';

const { A, B, C, D, E, F, G, H, I } = P;
const nine = regulationOf({ werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 });
const roles = new Map<PlayerId, Role>([
  [A, 'werewolf'],
  [B, 'werewolf'],
  [C, 'seer'],
  [D, 'medium'],
  [E, 'knight'],
  [F, 'madman'],
  [G, 'villager'],
  [H, 'villager'],
  [I, 'villager'],
]);
const all = new Set(roles.keys());
const ctx = (day: number, over: Partial<NightContext> = {}): NightContext => ({
  day,
  regulation: nine,
  roles,
  alive: all,
  ...over,
});
const act = (day: number, kind: NightAction['kind'], actor: PlayerId, target: PlayerId): NightAction => ({
  day,
  kind,
  actor,
  target,
});

describe('夜に必要な行動', () => {
  it('初日の夜: 襲撃・占い・護衛はレギュレーションしだい', () => {
    expect(requiredNightActions(ctx(0))).toEqual([]);
    expect(
      requiredNightActions(
        ctx(0, { regulation: { ...nine, firstNightAttack: true, firstNightSeer: 'free' } }),
      ).map((r) => r.kind),
    ).toEqual(['attack', 'divine']);
    expect(requiredNightActions(ctx(0, { regulation: { ...nine, firstNightSeer: 'random-white' } }))).toEqual(
      [],
    );
  });
  it('2日目以降: 生きている人狼・占い師・騎士', () => {
    expect(requiredNightActions(ctx(1))).toEqual([
      { kind: 'attack', actors: [A, B] },
      { kind: 'divine', actors: [C] },
      { kind: 'guard', actors: [E] },
    ]);
    expect(requiredNightActions(ctx(2, { alive: new Set([A, D, E, G]) })).map((r) => r.kind)).toEqual([
      'attack',
      'guard',
    ]);
  });
});

describe('夜の行動の検査', () => {
  it('有効な行動', () => {
    expect(validateNightAction(ctx(1), act(1, 'attack', A, G))).toBeNull();
    expect(validateNightAction(ctx(1), act(1, 'divine', C, A))).toBeNull();
    expect(validateNightAction(ctx(1), act(1, 'guard', E, C))).toBeNull();
  });
  it('無効な行動', () => {
    expect(validateNightAction(ctx(1), act(2, 'attack', A, G))).toMatch('日');
    expect(validateNightAction(ctx(1), act(1, 'attack', G, H))).toMatch('できる人');
    expect(validateNightAction(ctx(1), act(1, 'attack', A, B))).toMatch('人狼');
    expect(validateNightAction(ctx(1, { alive: new Set([A, B, C, E]) }), act(1, 'attack', A, G))).toMatch(
      '生きて',
    );
    expect(validateNightAction(ctx(1), act(1, 'divine', C, C))).toMatch('自分');
    expect(validateNightAction(ctx(1), act(1, 'guard', E, E))).toMatch('自分');
    expect(validateNightAction(ctx(0), act(0, 'guard', E, C))).toMatch('できない');
  });
  it('連続ガードの制限', () => {
    expect(validateNightAction(ctx(2, { previousGuard: C }), act(2, 'guard', E, C))).toMatch('続けて');
    expect(
      validateNightAction(
        ctx(2, { previousGuard: C, regulation: { ...nine, consecutiveGuard: true } }),
        act(2, 'guard', E, C),
      ),
    ).toBeNull();
  });
});

describe('夜の解決', () => {
  it('襲撃が通れば、朝（翌日）に襲撃の事実', () => {
    const r = resolveNight(ctx(1), [act(1, 'attack', A, G), act(1, 'guard', E, C), act(1, 'divine', C, B)]);
    expect(r.victim).toBe(G);
    expect(r.peaceful).toBe(false);
    expect(r.publicFacts).toEqual([{ kind: 'attack', day: 2, target: G }]);
    expect(r.privateResults.get(C)).toEqual([{ kind: 'divine', day: 2, by: C, target: B, result: 'black' }]);
    expect(r.privateResults.get(E)).toEqual([{ kind: 'guard', day: 2, by: E, target: C }]);
  });
  it('護衛が成功すれば平和な朝', () => {
    const r = resolveNight(ctx(1), [act(1, 'attack', B, C), act(1, 'guard', E, C)]);
    expect(r.attackTarget).toBe(C);
    expect(r.victim).toBeUndefined();
    expect(r.peaceful).toBe(true);
    expect(r.publicFacts).toEqual([]);
  });
  it('襲撃がない夜（初日で襲撃なし）も平和な朝', () => {
    const r = resolveNight(ctx(0), []);
    expect(r.peaceful).toBe(true);
    expect(r.privateResults.size).toBe(0);
  });
  it('狂人は占うと白、霊能者は処刑された人の色を知る', () => {
    const r = resolveNight(ctx(1, { executed: A }), [act(1, 'divine', C, F)]);
    expect(r.privateResults.get(C)![0]).toMatchObject({ result: 'white' });
    expect(r.privateResults.get(D)).toEqual([{ kind: 'medium', day: 2, by: D, target: A, result: 'black' }]);
    const g = resolveNight(ctx(1, { executed: G }), []);
    expect(g.privateResults.get(D)![0]).toMatchObject({ result: 'white' });
  });
  it('死んだ霊能者は結果を知らない', () => {
    const alive = new Set([...all].filter((p) => p !== D));
    expect(resolveNight(ctx(1, { alive, executed: A }), []).privateResults.has(D)).toBe(false);
  });
  it('無効な行動を渡すと例外', () => {
    expect(() => resolveNight(ctx(1), [act(1, 'attack', A, B)])).toThrow();
  });
});
