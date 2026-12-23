import { useState } from 'preact/hooks';
import type { SeatModel } from '@app/real/seatmap';
import type { RealVote } from '@app/real/session';
import { calledName } from '@app/shared/names';
import { seatStyle, TableShape, type SeatMapPlayer } from './SeatMap';
import s from './seatmap.module.css';

/**
 * 投票の段階の円（UX-17。ADR 0028）。話すときと同じ場所に並ぶ名前を押して、票の記録まで済ませる。
 * 1. 投票先の名前を押す（もう一度押すと選び直し） 2. その人に投票した人を何人でも押す 3. 真ん中の「記録する」を押す。
 * 記録すると1に戻り、続けて入れられる。記録した人の席には「→ 投票先」を出す。入れ直した票は後のものになる。
 */
export function VoteMap({
  seats,
  players,
  votes,
  rotation = 0,
  onRecord,
}: {
  readonly seats: readonly SeatModel[];
  readonly players: readonly SeatMapPlayer[];
  /** きょう記録した票。 */
  readonly votes: readonly RealVote[];
  readonly rotation?: number;
  readonly onRecord: (by: readonly string[], target: string) => void;
}) {
  const [target, setTarget] = useState<string | undefined>();
  const [by, setBy] = useState<readonly string[]>([]);
  const byId = new Map(players.map((p) => [p.id, p]));
  const nameOf = (id: string) => byId.get(id)?.name ?? id;
  const voted = new Map(votes.map((v) => [v.by, v.target]));
  const alive = players.filter((p) => p.alive);
  const count = alive.filter((p) => voted.has(p.id)).length;
  const reset = () => {
    setTarget(undefined);
    setBy([]);
  };
  const press = (id: string) => {
    if (target === undefined) setTarget(id);
    else if (id === target) reset();
    else setBy(by.includes(id) ? by.filter((x) => x !== id) : [...by, id]);
  };

  return (
    <div role="group" aria-label="円で投票">
      <p role="status" class={s['voteHint']}>
        {target === undefined
          ? '投票先の名前を押してください'
          : `${calledName(nameOf(target))}に投票した人を押してください`}
        <small>
          {target === undefined
            ? `きょうの票: ${count}/${alive.length}人を記録しました`
            : '何人でも選べます。投票先をもう一度押すと選び直し'}
        </small>
      </p>
      <div class={`${s['map']} ${s['vote']}`} data-no-swipe>
        <TableShape rot={rotation} />
        {seats.map((seat) => {
          const p = byId.get(seat.id);
          const dead = !p?.alive;
          const isTarget = seat.id === target;
          const picked = by.includes(seat.id);
          const to = voted.get(seat.id);
          const label = `${nameOf(seat.id)}${p?.mark ? ` ${p.mark}` : ''}`;
          const arrow = to !== undefined && !dead ? `→${nameOf(to)}` : '';
          return (
            <button
              key={seat.id}
              type="button"
              class={`${s['seat']} ${isTarget ? s['voteTarget'] : ''} ${picked ? s['selected'] : ''}`}
              style={seatStyle(seat, rotation)}
              data-seat={seat.id}
              disabled={dead}
              aria-pressed={isTarget || picked}
              aria-label={[label, arrow, isTarget && '投票先', dead && '（死亡）'].filter(Boolean).join(' ')}
              onClick={() => press(seat.id)}
            >
              <span class={s['seatName']} aria-hidden="true">
                {label}
              </span>
              {arrow && <small aria-hidden="true">{arrow}</small>}
              {isTarget && (
                <span class={s['targetMark']} aria-hidden="true">
                  投票先
                </span>
              )}
            </button>
          );
        })}
        <button
          type="button"
          class={s['center']}
          aria-label={
            target === undefined
              ? '投票先を選ぶ'
              : by.length === 0
                ? '投票した人を選ぶ'
                : `記録する ${by.length}人`
          }
          disabled={target === undefined || by.length === 0}
          onClick={() => {
            if (target === undefined || by.length === 0) return;
            onRecord(by, target);
            reset();
          }}
        >
          {target === undefined ? (
            <>
              <span>投票先を</span>
              <span>選ぶ</span>
            </>
          ) : by.length === 0 ? (
            <>
              <span>投票した</span>
              <span>人を選ぶ</span>
            </>
          ) : (
            <>
              <span>記録する</span>
              <small>{by.length}人</small>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
