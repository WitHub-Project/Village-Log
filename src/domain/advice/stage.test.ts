import { describe, expect, it } from 'vitest';
import { boardOf, firstPlayers, P, regulationOf } from '../test-support/builders';
import type { Fact, Phase } from '../types';
import { adviceStages, visibleWolvesAlive } from './stage';

const nine = regulationOf({ werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 });
const players = firstPlayers(9);
const stages = (day: number, phase: Phase, facts: Fact[] = []) =>
  adviceStages({ clock: { day, phase }, board: boardOf(players, facts), regulation: nine });
const deaths = (...ps: (keyof typeof P)[]): Fact[] =>
  ps.map((p, i) => ({ kind: i % 2 ? 'attack' : 'execute', day: 1 + Math.floor(i / 2), target: P[p] }));

describe('アドバイスのフェーズ（ADV-01）', () => {
  it('初日の議論・投票は「初日」', () => {
    expect(stages(1, 'day')).toEqual(['firstDay', 'any']);
    expect(stages(1, 'vote')).toEqual(['firstDay', 'any']);
  });
  it('朝は「朝」と、その日の議論のフェーズ', () => {
    expect(stages(1, 'morning')).toEqual(['morning', 'firstDay', 'any']);
    expect(stages(2, 'morning')).toEqual(['morning', 'midgame', 'any']);
    expect(stages(0, 'night0')).toEqual(['morning', 'any']);
  });
  it('2日目からは「中盤」、決選の前は「決選投票前」', () => {
    expect(stages(3, 'day')).toEqual(['midgame', 'any']);
    expect(stages(2, 'runoff')).toEqual(['beforeRunoff', 'midgame', 'any']);
  });
  it('間違えると人狼が勝つ日は「最終日」（公開の情報で数える）', () => {
    // 9人村で4人が亡くなり5人。人狼2人が生きていれば最終日
    const four = deaths('A', 'B', 'C', 'D');
    expect(stages(3, 'day', four)).toEqual(['finalDay', 'midgame', 'any']);
    // 霊能で黒が出た人が処刑されていれば、残りの人狼は1人で最終日ではない
    const withBlack: Fact[] = [
      ...four,
      { kind: 'co', day: 1, by: P.F, role: 'medium' },
      { kind: 'medium', day: 2, by: P.F, target: P.A, result: 'black' },
    ];
    expect(visibleWolvesAlive(boardOf(players, withBlack), nine)).toBe(1);
    expect(stages(3, 'day', withBlack)).toEqual(['midgame', 'any']);
    expect(stages(3, 'night', four)).toEqual(['any']);
  });
  it('夜・処刑・終了・準備は「全期間」だけ', () => {
    for (const phase of ['night', 'execution', 'ended', 'setup'] as const)
      expect(stages(2, phase)).toEqual(['any']);
  });
});
