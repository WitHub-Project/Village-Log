import { activeCos, buildBoard } from '@domain/board/board';
import type { FactLog } from '@domain/board/log';
import type { Color, DeathCause, PlayerId } from '@domain/types';
import { roleLabel } from './setup';

/**
 * 円の席に付ける印（UX-20。ADR 0031）。確定した事実だけから作り、あなたの本当の役職は入れない。
 * 名乗りは最後のもの、白・黒は占いと霊能の結果。違う結果が出ていれば両方を出す。
 */
export interface SeatMark {
  /** 名乗っている役職。 */
  readonly claim?: string;
  readonly results: readonly Color[];
  /** 死亡した人の、死因。 */
  readonly out?: string;
}

const OUT: Readonly<Record<DeathCause, string>> = { execute: '処刑', attack: '襲撃', suddenDeath: '突然死' };
export const COLOR_LABELS: Readonly<Record<Color, string>> = { white: '白', black: '黒' };

export type SeatMarkMap = Readonly<Record<string, SeatMark>>;

export function seatMarks(players: readonly PlayerId[], log: FactLog): SeatMarkMap {
  const board = buildBoard(players, log);
  return Object.fromEntries(
    players.map((p) => {
      const claim = activeCos(board)
        .filter((c) => c.by === p)
        .at(-1);
      const seen = new Set(board.results.filter((r) => r.target === p).map((r) => r.result));
      const death = board.status[p]?.death;
      return [
        p,
        {
          ...(claim ? { claim: roleLabel(claim.role) } : {}),
          results: (['white', 'black'] as const).filter((c) => seen.has(c)),
          ...(death ? { out: OUT[death.cause] } : {}),
        },
      ];
    }),
  );
}
