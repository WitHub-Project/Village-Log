import type { TableShape } from '@domain/content';
import { layoutSeats, pickSeat, vibrationMs, type Seat } from '@domain/seating/seating';
import type { PlayerId } from '@domain/types';

/**
 * 座席マップ（REAL-04。設計 10.2）の判定を画面に渡す。位置と角度は domain が決める。
 */
export interface SeatModel {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  /** 選んだときの振動の長さ（ms。向かいほど長い）。 */
  readonly vibrateMs: number;
}

export function seatModels(players: readonly string[], shape: TableShape): SeatModel[] {
  return layoutSeats(players as PlayerId[], shape).map((s) => ({
    id: s.player,
    x: s.x,
    y: s.y,
    angle: s.angle,
    vibrateMs: vibrationMs(s),
  }));
}

/** 中央からの指の移動（px）で席を選ぶ（24px 未満は null = 話者未定。8°のヒステリシス）。 */
export function pickSeatAt(
  seats: readonly SeatModel[],
  alive: ReadonlySet<string>,
  dx: number,
  dy: number,
  current: string | null,
): string | null {
  const domainSeats: Seat[] = seats.map((s) => ({
    player: s.id as PlayerId,
    x: s.x,
    y: s.y,
    angle: s.angle,
  }));
  return pickSeat(domainSeats, (p) => alive.has(p), dx, dy, current as PlayerId | null);
}
