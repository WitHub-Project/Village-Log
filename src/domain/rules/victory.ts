import { isWolf, type Role } from '../types';

export type Winner = 'village' | 'wolf';

/**
 * 勝敗（仕様 5.3 の前提）。生存者の役職から決める。
 * 人狼が0なら村人陣営、人狼が人間（狂人を含む）以上なら人狼陣営の勝ち。どちらでもなければ続く。
 */
export function judgeWinner(aliveRoles: Iterable<Role>): Winner | null {
  let wolves = 0;
  let humans = 0;
  for (const r of aliveRoles) {
    if (isWolf(r)) wolves++;
    else humans++;
  }
  if (wolves === 0) return 'village';
  if (wolves >= humans) return 'wolf';
  return null;
}

/** 人数だけで、ゲームが続いているか（生存する人狼が1人以上で、人間より少ない）。 */
export function gameContinues(aliveCount: number, wolvesAlive: number): boolean {
  return wolvesAlive >= 1 && wolvesAlive < aliveCount - wolvesAlive;
}

/**
 * 残りの吊り数（処刑できる回数の上限）。1日に処刑1人と襲撃1人が減る前提で、
 * 生存者が n 人なら floor((n - 1) / 2)。
 */
export function remainingExecutions(aliveCount: number): number {
  return Math.max(0, Math.floor((aliveCount - 1) / 2));
}

/**
 * 今日の処刑を間違える（人狼以外を処刑する）と人狼陣営が勝つか（C-10 の前提）。
 * 間違えると、処刑の後か次の朝の襲撃の後に、人狼が人間以上になる。
 */
export function isFinalDay(aliveCount: number, wolvesAlive: number): boolean {
  if (wolvesAlive < 1) return false;
  return 2 * wolvesAlive >= aliveCount - 2;
}
