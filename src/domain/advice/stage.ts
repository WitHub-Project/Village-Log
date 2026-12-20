import { alivePlayers, type Board } from '../board/board';
import type { AdviceStage } from '../content';
import type { Clock } from '../rules/progress';
import { isFinalDay } from '../rules/victory';
import type { Regulation } from '../types';

/**
 * アドバイスのフェーズ（ADV-01。仕様 5.6）。段階・日・吊り数から、いま当てはまるフェーズを決める。
 * 当てはまるものを具体的な順に並べ、最後は必ず「全期間」。
 */
export interface StageInput {
  readonly clock: Clock;
  readonly board: Board;
  readonly regulation: Regulation;
}

/**
 * 公開の情報から見た、生きている人狼の数の見込み（最大）。
 * 初めの人狼の数から、亡くなった人のうち霊能の黒が出た人を引く（秘匿情報は使わない）。
 */
export function visibleWolvesAlive(board: Board, regulation: Regulation): number {
  const dead = new Set(board.deaths.map((d) => d.target));
  const knownDeadWolves = new Set(
    board.results
      .filter((r) => r.kind === 'medium' && r.result === 'black' && dead.has(r.target))
      .map((r) => r.target),
  );
  return Math.max(0, regulation.roles.werewolf - knownDeadWolves.size);
}

export function adviceStages({ clock, board, regulation }: StageInput): AdviceStage[] {
  const out: AdviceStage[] = [];
  const { phase, day } = clock;
  if (phase === 'morning' || phase === 'night0') out.push('morning');
  if (phase === 'runoff') out.push('beforeRunoff');
  const talking = phase === 'day' || phase === 'vote' || phase === 'runoff' || phase === 'morning';
  if (talking && day >= 1) {
    const alive = alivePlayers(board).length;
    if (day >= 2 && isFinalDay(alive, visibleWolvesAlive(board, regulation))) out.push('finalDay');
    out.push(day === 1 ? 'firstDay' : 'midgame');
  }
  out.push('any');
  return out;
}
