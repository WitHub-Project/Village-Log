import type { SeatModel } from '@app/real/seatmap';
import { NO_PICK, pressable, pressName, type VotePick, type Votes } from '@app/real/votecircle';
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
 * 投票の段階の円（UX-17。ADR 0028）。話すときと同じ場所に並ぶ名前を押して、票の記録まで済ませる。
 * 1. 投票先の名前を押す（もう一度押すと選び直し） 2. その人に投票した人を何人でも押す 3. 真ん中の「記録する」を押す。
 * 記録すると1に戻り、続けて入れられる。記録した人の席には「→ 投票先」を出す。入れ直した票は後のものになる。
 *
 * 「訂正」（UX-19。ADR 0030）のボタンは円の下に置くので、選んでいるもの（pick）は画面が持つ。
 * 記録した票の訂正では、直す人を押す → 正しい投票先を押して真ん中の「直す」。投票先を選ばずに真ん中を押すと票を消す。
 */
export function VoteMap({
  seats,
  players,
  votes,
  look,
  rotation = 0,
  pick,
  onPick,
  onRecord,
  onCorrect,
}: {
  readonly seats: readonly SeatModel[];
  readonly players: readonly SeatMapPlayer[];
  /** きょう記録した票。 */
  readonly votes: Votes;
  /** テーブルの形と席の印（UX-20）。 */
  readonly look: SquareLook;
  readonly rotation?: number;
  readonly pick: VotePick;
  readonly onPick: (pick: VotePick) => void;
  readonly onRecord: (by: readonly string[], target: string) => void;
  /** 票の訂正。投票先がなければ、その人の票を消す。 */
  readonly onCorrect: (by: string, target?: string) => void;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const nameOf = (id: string) => byId.get(id)?.name ?? id;
  const called = (id: string) => calledName(nameOf(id));
  const alive = players.filter((p) => p.alive);
  const count = alive.filter((p) => votes.has(p.id)).length;
  const fixing = pick.step === 'fixWho' || pick.step === 'fixTo';
  const target = pick.step === 'voters' ? pick.target : pick.step === 'fixTo' ? pick.to : undefined;
  const box = squareProps(seats, look);
  /** いま選んでいる票の向きを、テーブルの上に線で出す。 */
  const lines =
    pick.step === 'voters'
      ? pick.by.map((by) => [by, pick.target] as const)
      : pick.step === 'fixTo' && target
        ? [[pick.who, target] as const]
        : [];
  const { hint, note, center } = guide(pick, called, votes, `${count}/${alive.length}`);

  return (
    <div role="group" aria-label="円で投票">
      <p role="status" class={s['voteHint']}>
        {hint}
        <small>{note}</small>
      </p>
      <div class={s['voteBar']} aria-hidden="true">
        <span style={{ width: `${(count / Math.max(alive.length, 1)) * 100}%` }} />
      </div>
      <div {...box} class={`${s['map']} ${s['vote']} ${box.class}`} data-no-swipe>
        <WoodTable look={look} rot={rotation} seats={seats} lines={lines} />
        {seats.map((seat) => {
          const p = byId.get(seat.id);
          const dead = !p?.alive;
          const isTarget = seat.id === target;
          const fixed = pick.step === 'fixTo' && seat.id === pick.who;
          const picked = fixed || (pick.step === 'voters' && pick.by.includes(seat.id));
          const to = votes.get(seat.id);
          const name = nameOf(seat.id);
          const label = `${name}${p?.mark ? ` ${p.mark}` : ''}`;
          const arrow = to !== undefined && (!dead || fixing) ? `→${nameOf(to)}` : '';
          const mark = look.marks[seat.id];
          const badge = isTarget ? '投票先' : fixed ? '直す人' : '';
          return (
            <button
              key={seat.id}
              type="button"
              class={`${s['seat']} ${isTarget ? s['voteTarget'] : ''} ${picked ? s['selected'] : ''}`}
              style={squareSeat(seat, rotation, look)}
              data-seat={seat.id}
              disabled={!pressable(pick, seat.id, !dead, votes)}
              aria-pressed={isTarget || picked}
              aria-label={[label, arrow, badge, dead && deadLabel(mark), markLabel(mark)]
                .filter(Boolean)
                .join(' ')}
              onClick={() => onPick(pressName(pick, seat.id, votes))}
            >
              <span class={s['seatName']} aria-hidden="true">
                {name}
              </span>
              {arrow && <small aria-hidden="true">{arrow}</small>}
              <SeatNote mark={arrow ? undefined : mark} {...(p?.mark ? { you: p.mark } : {})} />
              <SeatMarks look={look} seat={seat} rot={rotation} />
              {badge && (
                <span class={s['targetMark']} aria-hidden="true" style={innerRim(seat, rotation, look)}>
                  {badge}
                </span>
              )}
            </button>
          );
        })}
        <button
          type="button"
          class={`${s['center']} ${pick.step === 'fixTo' && !pick.to ? s['erase'] : ''}`}
          aria-label={center.label}
          disabled={!center.ready}
          onClick={() => {
            if (pick.step === 'voters') onRecord(pick.by, pick.target);
            else if (pick.step === 'fixTo') onCorrect(pick.who, pick.to);
            onPick(NO_PICK);
          }}
        >
          {center.lines.map((line) => (
            <span key={line}>{line}</span>
          ))}
          {center.small && <small>{center.small}</small>}
        </button>
      </div>
    </div>
  );
}

interface Guide {
  /** 円の上に出す、次に押すもの。 */
  readonly hint: string;
  readonly note: string;
  /** 真ん中のボタン。 */
  readonly center: {
    readonly label: string;
    readonly lines: readonly string[];
    readonly small?: string;
    readonly ready: boolean;
  };
}

/** いま選んでいるものに合わせた案内と、真ん中のボタンの文。 */
function guide(pick: VotePick, called: (id: string) => string, votes: Votes, count: string): Guide {
  switch (pick.step) {
    case 'target':
      return {
        hint: '投票先の名前を押してください',
        note: `きょうの票: ${count}人を記録しました`,
        center: { label: '投票先を選ぶ', lines: ['投票先を', '選ぶ'], ready: false },
      };
    case 'voters': {
      const n = pick.by.length;
      return {
        hint: `${called(pick.target)}に投票した人を押してください`,
        note: '何人でも選べます。「訂正」で1つ前に戻ります',
        center: n
          ? { label: `記録する ${n}人`, lines: ['記録する'], small: `${n}人`, ready: true }
          : { label: '投票した人を選ぶ', lines: ['投票した', '人を選ぶ'], ready: false },
      };
    }
    case 'fixWho':
      return {
        hint: '票を直す人の名前を押してください',
        note: '記録した票がある人を選べます',
        center: { label: '直す人を選ぶ', lines: ['直す人を', '選ぶ'], ready: false },
      };
    case 'fixTo': {
      const who = called(pick.who);
      const now = votes.get(pick.who);
      const from = now === undefined ? '' : called(now);
      return pick.to
        ? {
            hint: `${who}の票を ${from} → ${called(pick.to)} に直します`,
            note: '真ん中の「直す」で決まります',
            center: { label: '直す', lines: ['直す'], ready: true },
          }
        : {
            hint: `${who}の正しい投票先を押してください`,
            note: `今は「${from}」。票をなくすときは「票を消す」`,
            center: { label: '票を消す', lines: ['票を', '消す'], ready: true },
          };
    }
  }
}
