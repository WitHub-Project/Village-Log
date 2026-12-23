import { useId, useRef, useState } from 'preact/hooks';
import {
  moveItem,
  numberedSeats,
  seatName,
  seatPositions,
  type RealChoice,
  type RealSeatInput,
} from '@app/real/setup';
import s from './seatarrange.module.css';

/**
 * 設定の座席の図（UX-16。ADR 0027）。席を押すと名前の欄へ移り、ドラッグすると席を動かせる。
 * 動かしている間は、指にいちばん近い場所をあけてほかの席が詰め、離すと選んだ形（円卓・長机・コの字）の並びに収まる。
 * 読み上げとキーボードでは下の名前の欄を使うので、図は隠す（名前の欄は席の並び順なので、同じことができる）。
 */
type TableShape = RealChoice['tableShape'];
const HALF = 1.3;
/** 座席の位置（-1〜1）を図の座標にする。 */
const SPREAD = 1.1;
/** これより短い動きは、押しただけとみなす（px）。 */
const DRAG_PX = 8;
/** 席の直径（図の座標）。並びが詰まるときは、隣と重ならない大きさまで縮める。 */
const SEAT = 0.36;

const TABLES: Record<TableShape, string> = {
  round: 'M0.7 0A0.7 0.7 0 1 1 -0.7 0A0.7 0.7 0 1 1 0.7 0Z',
  long: 'M-0.9 -0.45H0.9V0.45H-0.9Z',
  ushape: 'M-0.86 -0.95H-0.5V0.3H0.5V-0.95H0.86V0.64H-0.86Z',
};

interface Drag {
  readonly no: number;
  readonly from: number;
  readonly to: number;
  readonly x: number;
  readonly y: number;
}

export function SeatArrange({
  seats: input,
  shape,
  onTap,
  onMove,
}: {
  readonly seats: readonly RealSeatInput[];
  readonly shape: TableShape;
  readonly onTap: (no: number) => void;
  readonly onMove: (from: number, to: number) => void;
}) {
  const wood = useId();
  const box = useRef<HTMLDivElement>(null);
  const press = useRef<{ id: number; no: number; from: number; x: number; y: number } | null>(null);
  /** ドラッグの後に届く click を、押したことにしない。 */
  const dragged = useRef(false);
  /** 画面を描く前に指が離れても、最後の位置で決められるように ref にも持つ。 */
  const last = useRef<Drag | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);

  const seats = numberedSeats(input);
  const slots = seatPositions(seats.length, shape).map((p) => ({ x: p.x * SPREAD, y: p.y * SPREAD }));
  const gap = Math.min(
    ...slots.flatMap((a, i) => slots.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y))),
  );
  const size = Math.min(SEAT, gap * 0.98);
  const order = drag ? moveItem(seats, drag.from, drag.to) : seats;
  const percent = (v: number) => `${((v + HALF) / (2 * HALF)) * 100}%`;

  const follow = (e: PointerEvent) => {
    const p = press.current;
    const r = box.current?.getBoundingClientRect();
    if (!p || !r || p.id !== e.pointerId) return;
    if (!dragged.current && Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_PX) return;
    dragged.current = true;
    const at = (v: number, start: number, length: number) =>
      Math.max(-HALF, Math.min(HALF, ((v - start) / length) * 2 * HALF - HALF));
    const x = at(e.clientX, r.left, r.width);
    const y = at(e.clientY, r.top, r.height);
    const far = slots.map((t) => Math.hypot(t.x - x, t.y - y));
    last.current = { no: p.no, from: p.from, to: far.indexOf(Math.min(...far)), x, y };
    setDrag(last.current);
  };
  const stop = () => {
    press.current = null;
    last.current = null;
    setDrag(null);
  };

  return (
    <div ref={box} class={s['map']} aria-hidden="true" data-testid="seat-map" data-shape={shape}>
      <svg class={s['table']} viewBox={`${-HALF} ${-HALF} ${2 * HALF} ${2 * HALF}`}>
        <defs>
          <radialGradient id={wood} gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1.1">
            <stop offset="0" stop-color="#8a5a34" />
            <stop offset="0.6" stop-color="#5a3820" />
            <stop offset="1" stop-color="#38210f" />
          </radialGradient>
        </defs>
        <path d={TABLES[shape]} stroke-linejoin="round" fill={`url(#${wood})`} />
      </svg>
      {/* 並びが変わっても要素は動かさない（番号順に置く）。動かすと、つかんでいる席の指が外れる */}
      {[...seats]
        .sort((a, b) => a.no - b.no)
        .map((seat) => {
          const i = order.findIndex((x) => x.no === seat.no);
          const held = drag?.no === seat.no;
          const at = held ? drag : slots[i]!;
          return (
            <div
              key={seat.no}
              class={held ? `${s['seat']} ${s['held']}` : s['seat']}
              style={{ left: percent(at.x), top: percent(at.y), width: `${(size / (2 * HALF)) * 100}%` }}
              data-seat={seat.no}
              onPointerDown={(e) => {
                if (press.current || e.button !== 0) return;
                dragged.current = false;
                press.current = { id: e.pointerId, no: seat.no, from: i, x: e.clientX, y: e.clientY };
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={follow}
              onPointerUp={(e) => {
                if (press.current?.id !== e.pointerId) return;
                const d = last.current;
                stop();
                if (d && d.to !== d.from) onMove(d.from, d.to);
              }}
              onPointerCancel={(e) => {
                if (press.current?.id === e.pointerId) stop();
              }}
              onClick={() => {
                if (!dragged.current) onTap(seat.no);
                dragged.current = false;
              }}
            >
              {[...seatName(seat, seat.no - 1)].slice(0, 3).join('')}
            </div>
          );
        })}
    </div>
  );
}
