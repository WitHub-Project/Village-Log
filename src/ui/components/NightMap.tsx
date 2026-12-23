import type { SeatModel } from '@app/real/seatmap';
import { calledName } from '@app/shared/names';
import type { SeatMapPlayer } from './SeatMap';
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
 * 夜の段階の円（UX-20。ADR 0031）。朝になって分かった犠牲者の名前を押し、真ん中のボタンで次の日の朝へ進む。
 * 誰も押さずに真ん中を押すと、襲撃のない朝になる。もう一度同じ名前を押すと選び直せる。
 */
export function NightMap({
  seats,
  players,
  look,
  rotation = 0,
  victim,
  onVictim,
  onDawn,
}: {
  readonly seats: readonly SeatModel[];
  readonly players: readonly SeatMapPlayer[];
  readonly look: SquareLook;
  readonly rotation?: number;
  readonly victim: string | undefined;
  readonly onVictim: (id: string | undefined) => void;
  readonly onDawn: () => void;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const box = squareProps(seats, look);
  const who = victim === undefined ? '' : calledName(byId.get(victim)?.name ?? victim);
  return (
    <div role="group" aria-label="円で襲撃を記録">
      <p role="status" class={s['voteHint']}>
        {victim === undefined ? '襲撃された人を押してください' : `${who}が襲撃されました`}
        <small>
          {victim === undefined
            ? '誰も襲撃されなかったら、まん中を押します'
            : 'まん中の「記録する」で、次の日の朝へ進みます'}
        </small>
      </p>
      <div {...box} class={`${s['map']} ${s['vote']} ${s['night']} ${box.class}`} data-no-swipe>
        <WoodTable look={look} rot={rotation} />
        {seats.map((seat) => {
          const p = byId.get(seat.id);
          const dead = !p?.alive;
          const picked = seat.id === victim;
          const mark = look.marks[seat.id];
          const name = p?.name ?? seat.id;
          const label = `${name}${p?.mark ? ` ${p.mark}` : ''}`;
          return (
            <button
              key={seat.id}
              type="button"
              class={`${s['seat']} ${picked ? s['voteTarget'] : ''}`}
              style={squareSeat(seat, rotation, look)}
              data-seat={seat.id}
              disabled={dead}
              aria-pressed={picked}
              aria-label={[label, picked && '襲撃', dead && deadLabel(mark), markLabel(mark)]
                .filter(Boolean)
                .join(' ')}
              onClick={() => onVictim(picked ? undefined : seat.id)}
            >
              <span class={s['seatName']} aria-hidden="true">
                {name}
              </span>
              <SeatNote mark={mark} {...(p?.mark ? { you: p.mark } : {})} />
              <SeatMarks look={look} seat={seat} rot={rotation} />
              {picked && (
                <span class={s['targetMark']} aria-hidden="true" style={innerRim(seat, rotation, look)}>
                  襲撃
                </span>
              )}
            </button>
          );
        })}
        <button
          type="button"
          class={s['center']}
          aria-label={victim === undefined ? '襲撃なし 朝へ進む' : `記録する 朝へ進む（襲撃: ${who}）`}
          onClick={onDawn}
        >
          <span>{victim === undefined ? '襲撃なし' : '記録する'}</span>
          <small>朝へ進む</small>
        </button>
      </div>
    </div>
  );
}
