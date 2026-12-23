import { useRef, useState } from 'preact/hooks';
import { unrotate } from '@app/real/orientation';
import { pickSeatAt, type SeatModel } from '@app/real/seatmap';
import { Icon } from './Icon';
import {
  deadLabel,
  innerRim,
  markLabel,
  SeatMarks,
  SeatNote,
  squareProps,
  squareSeat,
  WoodTable,
  type SquareLook,
} from './square';
import s from './seatmap.module.css';

/**
 * 座席マップ（REAL-04。仕様 4.1、設計 10.2）。
 * - 中央ボタンを押すと録音を始め、話者の方向へ24px以上滑らせると席を選ぶ（8°のヒステリシス）。動かさなければ話者未定
 * - 話者未定の録音中・直後に席をタップすると話者が決まる。席の長押しでもその人の録音を始める
 * - 直前の発言カードを席へドラッグすると話者を付け替える
 * - 次の話者候補は大きく表示し、死亡した人の席は薄くして選べない。選んだら席ごとの長さで振動する（iPhone は表示だけ）
 */
export interface SeatMapPlayer {
  readonly id: string;
  readonly name: string;
  readonly alive: boolean;
  readonly you?: boolean;
  /** 自分の席の記号（役職名は出さない。仕様 2.3）。 */
  readonly mark?: string;
}

export interface SeatMapProps {
  readonly seats: readonly SeatModel[];
  readonly players: readonly SeatMapPlayer[];
  readonly next: readonly string[];
  readonly recording: boolean;
  /** いまの録音（または直前の話者未定の録音）の話者。 */
  readonly speaker: string | null;
  /** 直前の録音の話者が未定で、タップを待っている。 */
  readonly awaitingSpeaker: boolean;
  readonly lastCard?: { readonly text: string; readonly speaker?: string };
  readonly onStart: (speaker: string | null) => void;
  readonly onSpeaker: (speaker: string | null) => void;
  readonly onEnd: () => void;
  readonly onAssign: (seat: string) => void;
  readonly onReassign?: (seat: string) => void;
  /** 音声入力がオフ・使えないときは中央ボタンを止める（席のタップと長押しも録音しない）。 */
  readonly voiceOff?: boolean;
  /** 方位での回転（度。時計回りが正。UX-03）。 */
  readonly rotation?: number;
  /** 中央ボタンを押している間 true（回転を止める）。 */
  readonly onHold?: (on: boolean) => void;
  /** リアルの村の見た目（木のテーブルと席の印。UX-20）。なければ、これまでの円（ソロの音声入力）。 */
  readonly square?: SquareLook;
}

const VIEW = 2.7;
const pos = (v: number) => `${((v + VIEW / 2) / VIEW) * 100}%`;
/** 回転した円の上の、席の位置。 */
function seatStyle(seat: SeatModel, rot: number): { readonly left: string; readonly top: string } {
  const t = (rot * Math.PI) / 180;
  return {
    left: pos(seat.x * Math.cos(t) - seat.y * Math.sin(t)),
    top: pos(seat.x * Math.sin(t) + seat.y * Math.cos(t)),
  };
}
/** 円卓の絵。 */
function TableShape({ rot }: { readonly rot: number }) {
  return (
    <svg
      class={s['table']}
      style={{ transform: `rotate(${rot}deg)` }}
      viewBox={`${-VIEW / 2} ${-VIEW / 2} ${VIEW} ${VIEW}`}
      aria-hidden="true"
    >
      <circle r="0.85" class={s['tableShape']} />
    </svg>
  );
}
const LONG_PRESS_MS = 500;
const vibrate = (ms: number) => {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(ms);
};

export function SeatMap(props: SeatMapProps) {
  const { seats, players, square } = props;
  const alive = new Set(players.filter((p) => p.alive).map((p) => p.id));
  const byId = new Map(players.map((p) => [p.id, p]));
  const swipe = useRef<{ x: number; y: number; current: string | null } | null>(null);
  const press = useRef<{ seat: string; timer: ReturnType<typeof setTimeout>; long: boolean } | null>(null);

  const rot = props.rotation ?? 0;
  const select = (seat: string | null) => {
    if (seat) vibrate(seats.find((x) => x.id === seat)?.vibrateMs ?? 30);
    props.onSpeaker(seat);
  };

  const look = square ? squareProps(seats, square) : undefined;

  return (
    <div
      {...look}
      class={look ? `${s['map']} ${look.class}` : s['map']}
      data-recording={props.recording}
      data-rotation={Math.round(rot)}
      data-no-swipe
    >
      {square ? <WoodTable look={square} rot={rot} /> : <TableShape rot={rot} />}

      {seats.map((seat) => {
        const p = byId.get(seat.id);
        const dead = !alive.has(seat.id);
        const next = props.next.includes(seat.id);
        const selected = props.speaker === seat.id;
        const mark = square?.marks[seat.id];
        const said = markLabel(mark);
        return (
          <button
            key={seat.id}
            type="button"
            class={`${s['seat']} ${next ? s['next'] : ''} ${selected ? s['selected'] : ''}`}
            style={square ? squareSeat(seat, rot, square) : seatStyle(seat, rot)}
            data-seat={seat.id}
            data-selected={selected ? 'true' : undefined}
            disabled={dead}
            aria-pressed={selected}
            aria-label={`${p?.name ?? seat.id}${p?.mark ? `（${p.mark}）` : ''}${next ? '次の話者候補' : ''}${dead ? deadLabel(mark) : ''}${said ? ` ${said}` : ''}`}
            onPointerDown={(e) => {
              if (dead || props.recording || props.awaitingSpeaker || props.voiceOff) return;
              const id = seat.id;
              press.current = {
                seat: id,
                long: false,
                timer: setTimeout(() => {
                  if (!press.current) return;
                  press.current.long = true;
                  vibrate(seat.vibrateMs);
                  props.onStart(id);
                }, LONG_PRESS_MS),
              };
              (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
            }}
            onPointerUp={() => {
              const pr = press.current;
              press.current = null;
              if (pr) {
                clearTimeout(pr.timer);
                if (pr.long) props.onEnd();
              }
            }}
            onClick={() => {
              if (dead) return;
              if (props.recording || props.awaitingSpeaker) props.onAssign(seat.id);
            }}
          >
            <span class={s['seatName']} aria-hidden="true">
              {p?.name ?? seat.id}
              {!square && p?.mark ? ` ${p.mark}` : ''}
            </span>
            {square && (
              <>
                <SeatNote mark={mark} {...(p?.mark ? { you: p.mark } : {})} />
                <SeatMarks look={square} seat={seat} rot={rot} />
              </>
            )}
            {next && (
              <span
                class={s['nextMark']}
                aria-hidden="true"
                style={square ? innerRim(seat, rot, square) : undefined}
              >
                次
              </span>
            )}
          </button>
        );
      })}

      <button
        type="button"
        class={`${s['center']} ${props.recording ? s['live'] : ''}`}
        disabled={props.voiceOff}
        aria-label={
          props.voiceOff
            ? '音声入力はオフ'
            : props.recording
              ? '録音中（指を離すと終わる）'
              : '押して話す（話者の方向へ滑らせる）'
        }
        onPointerDown={(e) => {
          (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
          swipe.current = { x: e.clientX, y: e.clientY, current: null };
          props.onHold?.(true);
          props.onStart(null);
        }}
        onPointerMove={(e) => {
          const sw = swipe.current;
          if (!sw) return;
          const u = unrotate(e.clientX - sw.x, e.clientY - sw.y, rot);
          const next = pickSeatAt(seats, alive, u.dx, u.dy, sw.current);
          if (next !== sw.current) {
            sw.current = next;
            select(next);
          }
        }}
        onPointerUp={() => {
          if (!swipe.current) return;
          swipe.current = null;
          props.onHold?.(false);
          props.onEnd();
        }}
        onPointerCancel={() => {
          if (!swipe.current) return;
          swipe.current = null;
          props.onHold?.(false);
          props.onEnd();
        }}
      >
        {square && <Icon name="mic" size={34} />}
        {square ? (
          <span>{props.voiceOff ? 'オフ' : props.recording ? '録音中' : '押して話す'}</span>
        ) : props.voiceOff ? (
          'オフ'
        ) : props.recording ? (
          '録音中'
        ) : (
          '話す'
        )}
      </button>

      {props.lastCard && (
        <LastCard
          class={s['card']!}
          base="translateX(-50%)"
          card={props.lastCard}
          players={players}
          onReassign={(seat) => props.onReassign?.(seat)}
        />
      )}
    </div>
  );
}

/** 直前の発言カード。席へドラッグすると話者を付け替える（死亡した人には付け替えない）。 */
export function LastCard({
  card,
  players,
  onReassign,
  class: cls,
  base = '',
}: {
  readonly card: { readonly text: string; readonly speaker?: string };
  readonly players: readonly SeatMapPlayer[];
  readonly onReassign: (seat: string) => void;
  readonly class: string;
  /** 置き場所のための transform（動かした分は、この前に足す）。 */
  readonly base?: string;
}) {
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  return (
    <div
      class={cls}
      role="note"
      aria-label="直前の発言（席へドラッグすると話者を付け替える）"
      data-no-swipe
      style={
        drag ? { transform: `translate(${drag.x}px, ${drag.y}px) ${base}`, pointerEvents: 'none' } : undefined
      }
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        start.current = { x: e.clientX, y: e.clientY };
        setDrag({ x: 0, y: 0 });
      }}
      onPointerMove={(e) => {
        if (start.current) setDrag({ x: e.clientX - start.current.x, y: e.clientY - start.current.y });
      }}
      onPointerUp={(e) => {
        start.current = null;
        setDrag(null);
        const el = document
          .elementsFromPoint(e.clientX, e.clientY)
          .find((x) => x instanceof HTMLElement && x.dataset['seat']) as HTMLElement | undefined;
        const id = el?.dataset['seat'];
        const to = players.find((p) => p.id === id);
        if (to?.alive && to.id !== card.speaker) onReassign(to.id);
      }}
    >
      <span class={s['cardSpeaker']}>
        {card.speaker ? (players.find((p) => p.id === card.speaker)?.name ?? '') : '話者未定'}
      </span>
      {card.text}
    </div>
  );
}
