import type { Board } from '../board';
import type { PlayerId } from '../types';

/**
 * ライン（設計 6.5・仕様 5.5）。関係グラフの辺の重み（庇い＋1、同調＋0.5、同じ投票先＋0.5、疑い−1）を
 * 2人ずつ合計する。重みは rules.v1.json の lineWeights で受ける。
 */
export interface LineWeights {
  readonly defend: number;
  readonly agree: number;
  readonly sameVote: number;
  readonly suspect: number;
}

export const DEFAULT_LINE_WEIGHTS: LineWeights = { defend: 1, agree: 0.5, sameVote: 0.5, suspect: -1 };

export interface Line {
  readonly a: PlayerId;
  readonly b: PlayerId;
  readonly weight: number;
}

/** 2人の組のキー（盤面の並びで小さい方を先に）。 */
function pairKey(board: Board, x: PlayerId, y: PlayerId): [PlayerId, PlayerId] {
  return board.players.indexOf(x) <= board.players.indexOf(y) ? [x, y] : [y, x];
}

/** 日ごとの最後の投票（決選を除く）。 */
export function finalVotes(board: Board): Map<number, Map<PlayerId, PlayerId>> {
  const out = new Map<number, Map<PlayerId, PlayerId>>();
  for (const v of board.votes) {
    if (v.runoff) continue;
    const day = out.get(v.day) ?? new Map<PlayerId, PlayerId>();
    day.set(v.by, v.target);
    out.set(v.day, day);
  }
  return out;
}

/** 2人ずつの辺の重みの合計（重みが0の組は含めない）。 */
export function pairWeights(board: Board, weights: LineWeights = DEFAULT_LINE_WEIGHTS): Line[] {
  const sums = new Map<string, Line>();
  const add = (x: PlayerId, y: PlayerId, w: number) => {
    if (x === y || w === 0) return;
    const [a, b] = pairKey(board, x, y);
    const key = `${a}\u0000${b}`;
    sums.set(key, { a, b, weight: (sums.get(key)?.weight ?? 0) + w });
  };
  for (const r of board.relations) {
    const w =
      r.type === 'defend'
        ? weights.defend
        : r.type === 'agree'
          ? weights.agree
          : r.type === 'suspect'
            ? weights.suspect
            : 0;
    add(r.from, r.to, w);
  }
  for (const day of finalVotes(board).values()) {
    const voters = [...day.entries()];
    for (let i = 0; i < voters.length; i++)
      for (let j = i + 1; j < voters.length; j++)
        if (voters[i]![1] === voters[j]![1]) add(voters[i]![0], voters[j]![0], weights.sameVote);
  }
  return [...sums.values()].filter((l) => l.weight !== 0);
}

/** ある2人の辺の重みの合計。 */
export function lineBetween(lines: readonly Line[], x: PlayerId, y: PlayerId): number {
  return lines.find((l) => (l.a === x && l.b === y) || (l.a === y && l.b === x))?.weight ?? 0;
}

/**
 * ラインの上位（仕様 5.5。INF-09）。重みが正の組を重い順に limit 組（既定3）。
 * 同じ重みなら盤面の並びで先の組を先にする。死んだ人を含めるかは includeDead で選ぶ。
 */
export function topLines(
  board: Board,
  weights: LineWeights = DEFAULT_LINE_WEIGHTS,
  opts: { readonly limit?: number; readonly includeDead?: boolean } = {},
): Line[] {
  const alive = (p: PlayerId) => opts.includeDead !== false || board.status[p]?.alive !== false;
  const order = (l: Line) => board.players.indexOf(l.a) * board.players.length + board.players.indexOf(l.b);
  return pairWeights(board, weights)
    .filter((l) => l.weight > 0 && alive(l.a) && alive(l.b))
    .sort((x, y) => y.weight - x.weight || order(x) - order(y))
    .slice(0, opts.limit ?? 3);
}
