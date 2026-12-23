import type { CSSProperties } from 'preact';
import { useId } from 'preact/hooks';
import { COLOR_LABELS, type SeatMark } from '@app/real/marks';
import type { SeatModel } from '@app/real/seatmap';
import s from './seatmap.module.css';

/**
 * リアルの村の円の見た目（UX-20。ADR 0031）: 木のテーブルと、そのまわりの席。
 * 話す・投票・夜の3つの円で同じ部品を使い、席の場所と印をそろえる。ソロの音声入力の円は、これまでの見た目のまま。
 */
export type TableForm = 'round' | 'long' | 'ushape';

/** 3つの円に共通の、テーブルの形と席の印。 */
export interface SquareLook {
  readonly form: TableForm;
  readonly marks: Readonly<Record<string, SeatMark>>;
  /** 方位で回している（長い机が縦になっても収まるように、縦も広く取る）。 */
  readonly turning: boolean;
}

/** 円の端から端まで（座席の座標）。席の分だけ、席の並び（-1〜1）より広い。横長の形は縦を詰める。 */
const WIDE = 2.45;
const viewOf = ({ form, turning }: SquareLook): readonly [number, number] => [
  WIDE,
  turning || form === 'round' ? WIDE : form === 'long' ? 1.75 : 2.1,
];
/** これより人数が多いと、席と印を小さくする。 */
const CROWDED = 12;

/** テーブルの形（座席の座標）。 */
const TABLES: Record<TableForm, string> = {
  round: 'M0.94 0A0.94 0.94 0 1 1 -0.94 0A0.94 0.94 0 1 1 0.94 0Z',
  long: 'M-0.94 -0.58H0.94Q1.06 -0.58 1.06 -0.46V0.46Q1.06 0.58 0.94 0.58H-0.94Q-1.06 0.58 -1.06 0.46V-0.46Q-1.06 -0.58 -0.94 -0.58Z',
  ushape: 'M-1 -1H-0.62V0.48H0.62V-1H1V0.8H-1Z',
};
/** 年輪（丸いテーブルだけ）: 半径と、切れ目の入れ方。 */
const RINGS = [
  [0.85, '0.44 0.05'],
  [0.73, '0.66 0.07'],
  [0.62, '0.3 0.06'],
  [0.52, '0.5 0.09'],
] as const;

/** 席の大きさ（円の幅に対する割合）・縦横の比・人数が多いかどうか。席は隣と重ならない大きさにする。 */
export function squareProps(seats: readonly SeatModel[], look: SquareLook) {
  const gap = Math.min(
    ...seats.flatMap((a, i) => seats.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y))),
  );
  const [w, h] = viewOf(look);
  const style: CSSProperties = {
    '--seat': `${((Math.min(gap, 0.6) * 0.96) / w) * 100}%`,
    '--ratio': String(w / h),
  };
  return {
    class: s['square'] ?? '',
    style,
    'data-form': look.form,
    'data-crowded': seats.length >= CROWDED,
  };
}

/** 方位で回した後の向き。 */
const turn = (x: number, y: number, rot: number) => {
  const t = (rot * Math.PI) / 180;
  return { x: x * Math.cos(t) - y * Math.sin(t), y: x * Math.sin(t) + y * Math.cos(t) };
};

/** 席の置き場所。 */
export function squareSeat(seat: SeatModel, rot: number, look: SquareLook): CSSProperties {
  const [w, h] = viewOf(look);
  const at = turn(seat.x, seat.y, rot);
  return { left: `${(at.x / w + 0.5) * 100}%`, top: `${(at.y / h + 0.5) * 100}%` };
}

/** 席から見た、テーブルの外の向き（長さ1）。 */
function outward(seat: SeatModel, rot: number, form: TableForm) {
  const d = Math.hypot(seat.x, seat.y) || 1;
  const [x, y] =
    form === 'long'
      ? [0, Math.sign(seat.y)]
      : form === 'round'
        ? [seat.x / d, seat.y / d]
        : seat.y >= 0.79
          ? [0, 1]
          : [Math.sign(seat.x), 0];
  return turn(x, y, rot);
}
/** 席の縁の、その向きの所。--dx・--dy は、札の大きさに合わせてさらに外へずらすときに使う。 */
const rim = (x: number, y: number): CSSProperties => ({
  left: `${50 + x * 50}%`,
  top: `${50 + y * 50}%`,
  '--dx': String(x),
  '--dy': String(y),
});

/** 席の、テーブル側の縁（「次」「投票先」などの札を置く。印や隣の席と重ならない）。 */
export function innerRim(seat: SeatModel, rot: number, look: SquareLook) {
  const o = outward(seat, rot, look.form);
  return rim(-o.x, -o.y);
}

/** テーブルの絵。lines は票の向き（投票した人 → 投票先）。 */
export function WoodTable({
  look,
  rot,
  seats = [],
  lines = [],
}: {
  readonly look: SquareLook;
  readonly rot: number;
  readonly seats?: readonly SeatModel[];
  readonly lines?: readonly (readonly [by: string, target: string])[];
}) {
  const id = useId();
  const { form } = look;
  const [w, h] = viewOf(look);
  const at = new Map(seats.map((x) => [x.id, turn(x.x, x.y, rot)]));
  return (
    <svg class={s['wood']} viewBox={`${-w / 2} ${-h / 2} ${w} ${h}`} aria-hidden="true">
      <defs>
        <radialGradient id={`${id}w`} gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1.1">
          <stop offset="0" class={s['woodLight']} />
          <stop offset="0.62" stop-color="#5a3820" />
          <stop offset="1" stop-color="#38210f" />
        </radialGradient>
        <marker
          id={`${id}a`}
          viewBox="0 0 8 8"
          refX="5"
          refY="4"
          markerWidth="5"
          markerHeight="5"
          orient="auto"
        >
          <path d="M0 0L8 4L0 8Z" fill="#ffb3a0" />
        </marker>
      </defs>
      <g transform={`rotate(${rot})`}>
        <path d={TABLES[form]} transform="translate(0 0.06)" fill="#00000080" />
        <path d={TABLES[form]} fill={`url(#${id}w)`} stroke="#2a180b" stroke-width="0.035" />
        {form === 'round' &&
          RINGS.map(([r, dash]) => (
            <circle key={r} r={r} class={s['ring']} stroke-width="0.012" stroke-dasharray={dash} />
          ))}
      </g>
      {lines.map(([by, target]) => {
        const a = at.get(by);
        const b = at.get(target);
        if (!a || !b) return null;
        const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const [u, v] = [(b.x - a.x) / d, (b.y - a.y) / d];
        return (
          <path
            key={by}
            d={`M${a.x + u * 0.26} ${a.y + v * 0.26}L${b.x - u * 0.32} ${b.y - v * 0.32}`}
            class={s['line']}
            stroke-width="0.022"
            stroke-dasharray="0.05 0.035"
            marker-end={`url(#${id}a)`}
          />
        );
      })}
    </svg>
  );
}

/** 役職の札に書く1文字（人狼は「人」では分からないので「狼」）。 */
export const roleInitial = (label: string) => (label === '人狼' ? '狼' : label.slice(0, 1));

/**
 * 席に付ける印: 名乗った役職の札と、占い・霊能の結果。円の外側の縁に置き、名前にも隣の席にも重ねない。
 * 文字は飾りとして CSS で出し、読み上げは席のボタンの名前（markLabel）に任せる。
 */
export function SeatMarks({
  look,
  seat,
  rot,
}: {
  readonly look: SquareLook;
  readonly seat: SeatModel;
  readonly rot: number;
}) {
  const mark = look.marks[seat.id];
  if (!mark || (!mark.claim && mark.results.length === 0)) return null;
  const o = outward(seat, rot, look.form);
  return (
    <span
      class={s['marks']}
      style={rim(o.x, o.y)}
      data-stack={Math.abs(o.x) > Math.abs(o.y) ? 'column' : 'row'}
      aria-hidden="true"
    >
      {mark.claim && <b class={s['claim']} data-role={mark.claim} data-text={roleInitial(mark.claim)} />}
      {mark.results.map((c) => (
        <b key={c} class={s['result']} data-color={c} data-text={COLOR_LABELS[c]} />
      ))}
    </span>
  );
}

/** 死亡した人の死因と、あなたの★（飾り。読み上げは席のボタンの名前）。 */
export function SeatNote({ mark, you }: { readonly mark: SeatMark | undefined; readonly you?: string }) {
  return (
    <>
      {you && <i class={s['star']} data-text={you} aria-hidden="true" />}
      {mark?.out && <small class={s['out']} data-text={mark.out} aria-hidden="true" />}
    </>
  );
}

/** 印の読み上げ（席のボタンの名前に足す）。 */
export function markLabel(mark: SeatMark | undefined): string {
  if (!mark) return '';
  return [mark.claim && `${mark.claim}CO`, ...mark.results.map((c) => COLOR_LABELS[c])]
    .filter(Boolean)
    .join('・');
}

/** 死亡の読み上げ（死因が分かれば添える）。 */
export const deadLabel = (mark: SeatMark | undefined) => (mark?.out ? `（死亡・${mark.out}）` : '（死亡）');
