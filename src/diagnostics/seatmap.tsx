import '../ui/global.css';
import { render } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { seatModels } from '@app/real/seatmap';
import { SeatMap } from '@ui/components/SeatMap';

/**
 * 座席マップの確かめ（REAL-04。tests/e2e/seatmap.spec.ts が読む）。本番には含めない。
 * 9人村の円卓（席7は死亡）。操作は #events に1行ずつ書く。
 */
const NAMES = ['あなた', 'タク', 'レン', 'ミオ', 'ケイ', 'ハル', 'ガク', 'ヒナ', 'ソウ'];
const ids = NAMES.map((_, i) => `p${i + 1}`);
const shape = (new URLSearchParams(location.search).get('shape') ?? 'round') as 'round' | 'long' | 'ushape';
const seats = seatModels(ids, shape);
const players = ids.map((id, i) => ({
  id,
  name: NAMES[i]!,
  alive: id !== 'p7',
  ...(i === 0 ? { you: true, mark: '★' } : {}),
}));

function Harness() {
  const [recording, setRecording] = useState(false);
  const [speaker, setSpeakerState] = useState<string | null>(null);
  const current = useRef<string | null>(null);
  const setSpeaker = (sp: string | null) => {
    current.current = sp;
    setSpeakerState(sp);
  };
  const [awaiting, setAwaiting] = useState(false);
  const [card, setCard] = useState<{ text: string; speaker?: string } | undefined>({
    text: '占い師COします',
    speaker: 'p2',
  });
  const [events, setEvents] = useState<string[]>([]);
  const log = (e: string) => setEvents((x) => [...x, e]);
  return (
    <main style={{ padding: '16px' }}>
      <h1>座席マップ</h1>
      <SeatMap
        seats={seats}
        players={players}
        next={['p4', 'p5']}
        recording={recording}
        speaker={speaker}
        awaitingSpeaker={awaiting}
        {...(card ? { lastCard: card } : {})}
        onStart={(sp) => {
          setRecording(true);
          setAwaiting(false);
          setSpeaker(sp);
          log(`start:${sp ?? '-'}`);
        }}
        onSpeaker={(sp) => {
          setSpeaker(sp);
          log(`speaker:${sp ?? '-'}`);
        }}
        onEnd={() => {
          setRecording(false);
          setAwaiting(current.current === null);
          log(`end:${current.current ?? '-'}`);
        }}
        onAssign={(seat) => {
          setSpeaker(seat);
          setAwaiting(false);
          log(`assign:${seat}`);
        }}
        onReassign={(seat) => {
          setCard((c) => (c ? { ...c, speaker: seat } : c));
          log(`reassign:${seat}`);
        }}
      />
      <ol id="events" aria-label="操作の記録" style={{ marginTop: '48px' }}>
        {events.map((e, i) => (
          <li key={i}>{e}</li>
        ))}
      </ol>
    </main>
  );
}

render(<Harness />, document.getElementById('app')!);
