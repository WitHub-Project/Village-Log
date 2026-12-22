import { activeCos, buildBoard } from '@domain/board/board';
import type { FactLog } from '@domain/board/log';
import { ROLE_LABELS, type Color, type PlayerId, type Role } from '@domain/types';

/**
 * 対戦の画面にいつも出しておくまとめ（UX-11）。公開の事実だけから作る。
 * 議論を読み返さなくても、誰が何を名乗り、どんな結果を言ったかと、昨夜のできごとが分かるようにする。
 */
export interface Claim {
  readonly by: string;
  readonly name: string;
  readonly role: Role;
  readonly label: string;
  /** その人が言った占い・霊能の結果（言った順）。 */
  readonly results: readonly { readonly target: string; readonly result: Color }[];
}

export interface MorningNews {
  readonly day: number;
  /** 昨夜襲われた人の id（誰も襲われなければなし）。 */
  readonly victim?: string;
  /** 前の日に処刑された人の id。 */
  readonly executed?: string;
}

export function summarize(
  players: readonly PlayerId[],
  log: FactLog,
  day: number,
  nameOf: (p: string) => string,
): { readonly claims: readonly Claim[]; readonly morning: MorningNews } {
  const board = buildBoard(players, log);
  const claims = activeCos(board).map((c) => ({
    by: c.by,
    name: nameOf(c.by),
    role: c.role,
    label: ROLE_LABELS[c.role],
    results: board.results
      .filter((r) => r.by === c.by)
      .map((r) => ({ target: nameOf(r.target), result: r.result })),
  }));
  const victim = board.deaths.find((d) => d.cause === 'attack' && d.day === day)?.target;
  const executed = board.deaths.find((d) => d.cause === 'execute' && d.day === day - 1)?.target;
  return {
    claims,
    morning: { day, ...(victim ? { victim } : {}), ...(executed ? { executed } : {}) },
  };
}
