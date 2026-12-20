import { describe, expect, it } from 'vitest';
import { roleCounts, type Regulation, type Role } from '../types';
import { isValidRegulation, validateRegulation } from './regulation';
import { gameContinues, isFinalDay, judgeWinner, remainingExecutions } from './victory';

const nine: Regulation = {
  id: 'r9',
  name: '9人村',
  roles: roleCounts({ werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 }),
  firstNightSeer: 'random-white',
  firstNightAttack: false,
  consecutiveGuard: false,
  villagersNeverLie: true,
  runoffTie: 'none',
};

describe('validateRegulation', () => {
  it('9人村は正しい', () => {
    expect(validateRegulation(nine)).toEqual([]);
    expect(isValidRegulation(nine, 9)).toBe(true);
  });
  it('人数が合わない', () => {
    expect(validateRegulation(nine, 8)).toEqual(['役職の合計（9）とプレイヤーの人数（8）が違う']);
  });
  it('人狼がいない・人狼が多すぎる', () => {
    expect(validateRegulation({ ...nine, roles: roleCounts({ villager: 5 }) })).toContain('人狼が0人');
    expect(validateRegulation({ ...nine, roles: roleCounts({ werewolf: 2, villager: 2 }) })).toContain(
      'はじめから人狼が人間以上いる',
    );
  });
  it('人数の範囲', () => {
    expect(validateRegulation({ ...nine, roles: roleCounts({ werewolf: 1, villager: 2 }) })[0]).toMatch(
      /人数は/,
    );
    expect(validateRegulation({ ...nine, roles: roleCounts({ werewolf: 3, villager: 13 }) })[0]).toMatch(
      /人数は/,
    );
  });
  it('能力者と狂人は1人まで', () => {
    expect(validateRegulation({ ...nine, roles: { ...nine.roles, seer: 2, villager: 2 } })).toContain(
      'seer は0〜1人（2人）',
    );
  });
  it('占い師がいないのに初日占い', () => {
    expect(validateRegulation({ ...nine, roles: { ...nine.roles, seer: 0, villager: 4 } })).toContain(
      '占い師がいないのに初日占いがある',
    );
  });
  it('id・名前が空、人数が小数', () => {
    const errors = validateRegulation({ ...nine, id: '', name: '', roles: { ...nine.roles, villager: 2.5 } });
    expect(errors).toEqual(expect.arrayContaining(['id が空', '名前が空', 'villager の人数が不正: 2.5']));
  });
});

describe('judgeWinner', () => {
  const r = (...roles: Role[]) => roles;
  it('人狼が0なら村人陣営の勝ち', () => {
    expect(judgeWinner(r('villager', 'madman'))).toBe('village');
  });
  it('人狼が人間以上なら人狼陣営の勝ち（狂人は人間として数える）', () => {
    expect(judgeWinner(r('werewolf', 'villager'))).toBe('wolf');
    expect(judgeWinner(r('werewolf', 'madman'))).toBe('wolf');
    expect(judgeWinner(r('werewolf', 'werewolf', 'seer', 'madman'))).toBe('wolf');
  });
  it('どちらでもなければ続く', () => {
    expect(judgeWinner(r('werewolf', 'villager', 'madman'))).toBeNull();
    expect(judgeWinner(r('werewolf', 'werewolf', 'seer', 'madman', 'villager'))).toBeNull();
  });
});

describe('吊り数と最終日', () => {
  it('残りの吊り数は floor((n-1)/2)', () => {
    expect([9, 8, 7, 5, 3, 2, 1, 0].map(remainingExecutions)).toEqual([4, 3, 3, 2, 1, 0, 0, 0]);
  });
  it('ゲームが続いているか', () => {
    expect(gameContinues(9, 2)).toBe(true);
    expect(gameContinues(4, 2)).toBe(false);
    expect(gameContinues(5, 0)).toBe(false);
  });
  it('最終日（間違えると負け）', () => {
    expect(isFinalDay(5, 1)).toBe(false);
    expect(isFinalDay(4, 1)).toBe(true);
    expect(isFinalDay(3, 1)).toBe(true);
    expect(isFinalDay(6, 2)).toBe(true);
    expect(isFinalDay(7, 2)).toBe(false);
    expect(isFinalDay(9, 0)).toBe(false);
  });
});
