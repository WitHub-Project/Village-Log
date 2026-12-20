import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  actorOf,
  countRoles,
  dayOf,
  factId,
  isClaimable,
  isNight,
  isVoting,
  isWolf,
  playerId,
  roleCounts,
  teamOf,
  totalPlayers,
  wolfSideCount,
  type Fact,
  type FactId,
  type PlayerId,
  type Role,
} from './index';

const A = playerId('A');
const B = playerId('B');

describe('ブランド型', () => {
  it('PlayerId と FactId は string から直接は作れない', () => {
    expectTypeOf<PlayerId>().not.toEqualTypeOf<string>();
    expectTypeOf<FactId>().not.toEqualTypeOf<PlayerId>();
    expectTypeOf(playerId('x')).toEqualTypeOf<PlayerId>();
    expectTypeOf(factId('1')).toEqualTypeOf<FactId>();
  });
});

describe('役職と陣営', () => {
  it('人狼と狂人は人狼陣営、ほかは村人陣営', () => {
    const teams = (['villager', 'seer', 'medium', 'knight', 'werewolf', 'madman'] as Role[]).map(teamOf);
    expect(teams).toEqual(['village', 'village', 'village', 'village', 'wolf', 'wolf']);
  });
  it('勝敗では狂人を人間として数える', () => {
    expect(isWolf('werewolf')).toBe(true);
    expect(isWolf('madman')).toBe(false);
  });
  it('CO の対象は占い師・霊能者・騎士', () => {
    expect(
      (['villager', 'seer', 'medium', 'knight', 'werewolf', 'madman'] as Role[]).filter(isClaimable),
    ).toEqual(['seer', 'medium', 'knight']);
  });
  it('役職数を数え、合計を出す', () => {
    const nine = roleCounts({ werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 });
    expect(totalPlayers(nine)).toBe(9);
    expect(wolfSideCount(nine)).toBe(3);
    expect(countRoles(['werewolf', 'werewolf', 'seer'])).toMatchObject({ werewolf: 2, seer: 1, villager: 0 });
  });
  it('負の数や小数の役職数は拒む', () => {
    expect(() => roleCounts({ werewolf: -1 })).toThrow();
    expect(() => roleCounts({ villager: 1.5 })).toThrow();
  });
});

describe('段階', () => {
  it('投票と夜を判定する', () => {
    expect(isVoting('vote')).toBe(true);
    expect(isVoting('runoff')).toBe(true);
    expect(isVoting('day')).toBe(false);
    expect(isNight('night0')).toBe(true);
    expect(isNight('night')).toBe(true);
    expect(isNight('morning')).toBe(false);
  });
});

describe('事実', () => {
  it('主体と日を取り出す', () => {
    const facts: Fact[] = [
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'relation', day: 2, from: B, to: A, type: 'suspect' },
      { kind: 'execute', day: 2, target: A },
      { kind: 'phase', day: 3, phase: 'morning' },
      { kind: 'retract', factId: factId('1') },
    ];
    expect(facts.map(actorOf)).toEqual([A, B, undefined, undefined, undefined]);
    expect(facts.map(dayOf)).toEqual([1, 2, 2, 3, undefined]);
  });
  it('Fact の種類は凍結した一覧と一致する（変えるときは ADR-0002 を更新し、IndexedDB を移行する）', () => {
    expectTypeOf<Fact['kind']>().toEqualTypeOf<
      | 'co'
      | 'coWithdraw'
      | 'nonCo'
      | 'divine'
      | 'medium'
      | 'guardClaim'
      | 'voteDeclare'
      | 'vote'
      | 'execute'
      | 'attack'
      | 'suddenDeath'
      | 'relation'
      | 'talk'
      | 'phase'
      | 'retract'
    >();
  });
});
