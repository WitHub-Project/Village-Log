import type { Board } from '../board/board';
import type { PlayerId } from '../types';

/**
 * 座席マップ（REAL-01。設計 10.2、仕様 4.1）。席の並び・方向スワイプでの席の選択・次の話者候補。
 * 座標は画面の向き（右が x、下が y）。角度は atan2(y, x) の度（0〜360。90° が真下＝あなた）。
 */
export const TABLE_SHAPES = ['round', 'long', 'u'] as const;
export type TableShape = (typeof TABLE_SHAPES)[number];

export const MAX_SEATS = 15;
/** これより短い移動は「話者未定」（px）。 */
export const MIN_SWIPE_PX = 24;
/** 隣の席との境目をこえてから切り替えるまでの角度（ヒステリシス）。 */
export const HYSTERESIS_DEG = 8;

export interface Seat {
  readonly player: PlayerId;
  /** 中央を原点にした位置（-1〜1 の範囲）。 */
  readonly x: number;
  readonly y: number;
  /** 中央からの角度（度）。 */
  readonly angle: number;
}

const deg = (rad: number) => (rad * 180) / Math.PI;
export const normalize = (a: number) => ((a % 360) + 360) % 360;
/** 2つの角度の差（0〜180）。 */
export const angleDiff = (a: number, b: number) => {
  const d = Math.abs(normalize(a) - normalize(b));
  return d > 180 ? 360 - d : d;
};

const seat = (player: PlayerId, x: number, y: number): Seat => ({
  player,
  x: Math.abs(x) < 1e-12 ? 0 : x,
  y: Math.abs(y) < 1e-12 ? 0 : y,
  angle: normalize(deg(Math.atan2(y, x))),
});

interface Segment {
  readonly from: readonly [number, number];
  readonly to: readonly [number, number];
}

/** 辺の上に、道のりで等間隔に並べる（最初の人は道の始まり）。 */
function alongPath(players: readonly PlayerId[], path: readonly Segment[]): Seat[] {
  const lengths = path.map((s) => Math.hypot(s.to[0] - s.from[0], s.to[1] - s.from[1]));
  const total = lengths.reduce((a, b) => a + b, 0);
  return players.map((p, i) => {
    let d = (i * total) / players.length;
    for (const [k, s] of path.entries()) {
      const len = lengths[k]!;
      if (d < len - 1e-12 || k === path.length - 1) {
        const t = len === 0 ? 0 : d / len;
        return seat(p, s.from[0] + (s.to[0] - s.from[0]) * t, s.from[1] + (s.to[1] - s.from[1]) * t);
      }
      d -= len;
    }
    throw new Error('到達しない');
  });
}

/**
 * 席の並び。players はあなたから時計回り（先頭があなた）。あなたは真下に置く。
 * 円卓は円周上、長机は上下の2辺、コの字は左・下・右の3辺（上が開く）。
 */
export function layoutSeats(players: readonly PlayerId[], shape: TableShape): Seat[] {
  if (players.length === 0 || players.length > MAX_SEATS)
    throw new Error(`席の数は1〜${MAX_SEATS}: ${players.length}`);
  const n = players.length;
  switch (shape) {
    case 'round':
      return players.map((p, i) => {
        const a = ((90 + (i * 360) / n) * Math.PI) / 180;
        return seat(p, Math.cos(a), Math.sin(a));
      });
    case 'long':
      // 下の辺の中央（あなた）→ 左へ → 上の辺を右へ → 下の辺の右から中央へ
      return alongPath(players, [
        { from: [0, 0.6], to: [-1, 0.6] },
        { from: [-1, -0.6], to: [1, -0.6] },
        { from: [1, 0.6], to: [0, 0.6] },
      ]);
    case 'u':
      // 下の辺の中央（あなた）→ 左へ → 左の辺を上へ → 右の辺を下へ → 下の辺の右から中央へ
      return alongPath(players, [
        { from: [0, 0.8], to: [-0.8, 0.8] },
        { from: [-1, 0.6], to: [-1, -0.8] },
        { from: [1, -0.8], to: [1, 0.6] },
        { from: [0.8, 0.8], to: [0, 0.8] },
      ]);
  }
}

export interface SwipeOptions {
  readonly minPx?: number;
  readonly hysteresisDeg?: number;
}

/**
 * 中央からの指の移動（dx, dy。px）で席を選ぶ。短ければ null（話者未定）。
 * いま選んでいる席（current）は、隣の席との境目を hysteresis 度こえるまで変えない。死亡した人は選べない。
 */
export function pickSeat(
  seats: readonly Seat[],
  alive: (p: PlayerId) => boolean,
  dx: number,
  dy: number,
  current?: PlayerId | null,
  opts: SwipeOptions = {},
): PlayerId | null {
  if (Math.hypot(dx, dy) < (opts.minPx ?? MIN_SWIPE_PX)) return null;
  const a = normalize(deg(Math.atan2(dy, dx)));
  const usable = seats.filter((s) => alive(s.player));
  if (usable.length === 0) return null;
  const best = usable.reduce((b, s) => (angleDiff(a, s.angle) < angleDiff(a, b.angle) ? s : b));
  const cur = current == null ? undefined : usable.find((s) => s.player === current);
  if (!cur || cur.player === best.player) return best.player;
  // 境目（2席の真ん中）を δ こえると、差は 2δ になる
  const past = (angleDiff(a, cur.angle) - angleDiff(a, best.angle)) / 2;
  return past >= (opts.hysteresisDeg ?? HYSTERESIS_DEG) ? best.player : cur.player;
}

/** 席の振動の長さ（ms）。向かいの席ほど長い（仕様 4.1）。 */
export function vibrationMs(s: Seat, shortMs = 20, longMs = 60): number {
  const fromYou = angleDiff(s.angle, 90) / 180;
  return Math.round(shortMs + (longMs - shortMs) * fromYou);
}

/**
 * 次の話者候補（最大2席）。名指し（質問・疑い）されてまだ答えていない人を先に、
 * 次に、直前の話者から席順で次の生存者。
 */
export function nextSpeakers(
  board: Board,
  seatOrder: readonly PlayerId[],
  lastSpeaker: PlayerId | undefined,
  day: number = board.day,
): PlayerId[] {
  const alive = (p: PlayerId) => board.status[p]?.alive !== false;
  const today = board.relations.filter((r) => r.day === day);
  const out: PlayerId[] = [];
  const add = (p: PlayerId | undefined) => {
    if (p !== undefined && alive(p) && !out.includes(p) && out.length < 2) out.push(p);
  };
  // 新しい名指しから
  for (let i = today.length - 1; i >= 0; i--) {
    const r = today[i]!;
    if (r.type !== 'question' && r.type !== 'suspect') continue;
    if (r.to === r.from || r.to === lastSpeaker) continue;
    const answered = today.slice(i + 1).some((x) => x.from === r.to);
    if (!answered) add(r.to);
  }
  if (lastSpeaker !== undefined) {
    const i = seatOrder.indexOf(lastSpeaker);
    for (let k = 1; i >= 0 && k < seatOrder.length; k++) {
      const p = seatOrder[(i + k) % seatOrder.length]!;
      if (alive(p) && p !== lastSpeaker) {
        add(p);
        break;
      }
    }
  }
  return out;
}
