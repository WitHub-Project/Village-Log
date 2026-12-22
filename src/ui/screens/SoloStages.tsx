import { useEffect, useId, useRef, useState } from 'preact/hooks';
import type { ChatLine, SoloPlayer, SoloScreen, VoteAnnouncement } from '@app/solo/play';
import { roleLabel } from '@app/solo/setup';
import { Avatar, Button, Card } from '../components';
import { VillageScene } from '../components/Scene';
import g from '../components/game.module.css';
import s from './play.module.css';

/** ソロの対戦の画面の部分（UX-11。ADR 0020）: 顔ぶれ・投票と夜・朝の知らせ。 */
const percent = (v: number | undefined) => Math.round((v ?? 0) * 100);

/** 顔（あなたは「私」）。 */
export function Face({ player, size = 40 }: { readonly player: SoloPlayer; readonly size?: number }) {
  return player.portrait ? (
    <Avatar src={player.portrait} name="" personality={player.personality} size={size} />
  ) : (
    <span class={g['you']} style={{ width: `${size}px`, height: `${size}px` }} aria-hidden="true">
      私
    </span>
  );
}

/** 顔ぶれの帯。押すとその人のシートを開く。練習モードでは人狼度も出す。 */
export function People({
  screen,
  onPick,
}: {
  readonly screen: SoloScreen;
  readonly onPick: (id: string) => void;
}) {
  return (
    <ul class={g['people']} aria-label="プレイヤー" data-no-swipe>
      {screen.players.map((p) => {
        const role = screen.revealedRoles?.[p.id];
        const wolf = screen.wolf && !p.you ? percent(screen.wolf[p.id]) : undefined;
        const body = (
          <>
            <Face player={p} size={34} />
            <span class={g['personName']}>{p.name}</span>
            {!p.alive && <span class={s['visuallyHidden']}>（死亡）</span>}
            {role && <span class={g['personName']}>{roleLabel(role)}</span>}
          </>
        );
        return (
          <li key={p.id} class={p.alive ? undefined : g['dead']}>
            {p.you ? (
              <span class={g['person']}>{body}</span>
            ) : (
              <button type="button" class={g['person']} aria-haspopup="dialog" onClick={() => onPick(p.id)}>
                {body}
              </button>
            )}
            {wolf !== undefined && (
              <span
                class={g['wolf']}
                role="meter"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={wolf}
                aria-label={`${p.name}の人狼度 ${wolf}%`}
              >
                <span style={{ width: `${wolf}%` }} />
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** その人のきょうの発言（新しいほうから3件まで）。 */
export function Said({
  chat,
  id,
  day,
}: {
  readonly chat: readonly ChatLine[];
  readonly id: string;
  readonly day: number;
}) {
  const lines = chat.filter((c) => c.speaker === id && c.day === day).slice(-3);
  return (
    <div class={g['said']}>
      <p class={g['muted']}>きょうの発言</p>
      {lines.length === 0 ? <p>まだ話していません。</p> : null}
      {lines.map((l) => (
        <p key={l.id}>「{l.text}」</p>
      ))}
    </div>
  );
}

/** 投票の結果（処刑された人・票数・全員の投票先）。 */
export function VoteResult({ vote }: { readonly vote: VoteAnnouncement }) {
  return (
    <Card title={`${vote.day}日目の${vote.runoff ? '決選投票' : '投票'}の結果`}>
      {vote.executed && <p>{vote.executed}さんが処刑されました。</p>}
      <ul class={s['tally']} aria-label="票数">
        {vote.tally.map((t) => (
          <li key={t.name}>
            {t.name}: {t.count}票
          </li>
        ))}
      </ul>
      <ul class={s['ballots']} aria-label="全員の投票先">
        {vote.ballots.map((b) => (
          <li key={b.by}>
            {b.by} → {b.target}
          </li>
        ))}
      </ul>
    </Card>
  );
}

const VOTE = { region: '投票する人を選ぶ', title: '誰に投票する？', act: 'に投票する' } as const;
const NIGHT = {
  attack: { region: '襲撃する人を選ぶ', title: '誰を襲う？', act: 'を襲う' },
  divine: { region: '占う人を選ぶ', title: '誰を占う？', act: 'を占う' },
  guard: { region: '守る人を選ぶ', title: '誰を守る？', act: 'を守る' },
} as const;

/**
 * 投票と夜の行動。顔で選び、その人の発言を見てから、下のボタンで決める
 * （顔を押しただけでは決まらないので、押し間違えても選び直せる）。
 * 投票は、まだ誰も投票していなければ「← プレイ画面へ」で議論に戻れる（押し間違えた「投票へ」の取り消し。UX-12）。
 */
export function Choose({
  screen,
  onDecide,
  onReadBack,
  onBack,
}: {
  readonly screen: SoloScreen;
  readonly onDecide: (id: string) => void;
  readonly onReadBack: () => void;
  readonly onBack?: (() => void) | undefined;
}) {
  const [picked, setPicked] = useState<string | undefined>();
  const w = screen.awaiting;
  if (w.kind !== 'vote' && w.kind !== 'night') return null;
  const word = w.kind === 'vote' ? VOTE : NIGHT[w.action];
  const target = screen.players.find((p) => p.id === picked);
  const result = screen.lastVote?.day === screen.day ? screen.lastVote : undefined;
  return (
    <>
      <div class={g['choose']}>
        {w.kind === 'night' && (
          <div class={`${g['banner']} ${g['bannerTop']}`}>
            <VillageScene time="night" />
          </div>
        )}
        <section aria-label={word.region} class={g['ask']}>
          <h2 class={g['chooseTitle']}>{word.title}</h2>
          {w.kind === 'night' && w.action === 'attack' && screen.wishes.length > 0 && (
            <ul class={s['wishes']} aria-label="仲間の希望">
              {screen.wishes.map((x) => (
                <li key={x.mate}>
                  {x.mate}の希望: {x.target}
                </li>
              ))}
            </ul>
          )}
          <div class={g['faces']}>
            {screen.players
              .filter((p) => w.candidates.some((c) => c === p.id))
              .map((p) => (
                <button
                  key={p.id}
                  type="button"
                  class={g['face']}
                  aria-pressed={picked === p.id}
                  disabled={screen.busy}
                  onClick={() => setPicked(p.id)}
                >
                  <Face player={p} size={72} />
                  {p.name}
                </button>
              ))}
          </div>
        </section>
        {target && (
          <section aria-label={`${target.name}さんについて`} class={g['detail']}>
            <div class={g['detailHead']}>
              <strong>{target.name}</strong>
              {screen.wolf && !target.you && <span>人狼度 {percent(screen.wolf[target.id])}%</span>}
            </div>
            <Said chat={screen.chat} id={target.id} day={screen.day} />
          </section>
        )}
        {result && <VoteResult vote={result} />}
      </div>
      <div class={g['dock']}>
        <Button
          variant="primary"
          disabled={screen.busy || !target}
          onClick={() => target && onDecide(target.id)}
        >
          {target ? `${target.name}さん${word.act}` : '相手を選んでください'}
        </Button>
        {onBack ? (
          <div class={g['backRow']}>
            <Button variant="ghost" disabled={screen.busy} onClick={onBack}>
              ← プレイ画面へ
            </Button>
            <Button variant="ghost" onClick={onReadBack}>
              議論を読み返す
            </Button>
          </div>
        ) : (
          <Button variant="ghost" onClick={onReadBack}>
            議論を読み返す
          </Button>
        )}
      </div>
    </>
  );
}

/** 朝の知らせ。日が変わったときに1回だけ、画面いっぱいに出す。 */
export function Morning({ screen, onClose }: { readonly screen: SoloScreen; readonly onClose: () => void }) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector('button')?.focus({ preventScroll: true });
  }, []);
  const { morning, lastVote } = screen;
  const victim = screen.players.find((p) => p.id === morning.victim);
  const executed = screen.players.find((p) => p.id === morning.executed);
  const who = victim?.you ? 'あなたは' : `${victim?.name ?? ''}さんが`;
  return (
    <div
      ref={box}
      class={g['morning']}
      role="dialog"
      aria-modal="true"
      aria-labelledby={id}
      data-no-swipe
      tabIndex={-1}
    >
      <VillageScene time="dawn" class={g['morningSky']} />
      <p class={g['morningDay']}>{screen.day}日目</p>
      <h2 id={id}>朝が来ました</h2>
      <div class={g['morningCard']}>
        {victim && (
          <div class={g['morningFace']}>
            <Face player={victim} size={104} />
          </div>
        )}
        <p class={g['morningNews']}>
          {victim ? `昨夜、${who}\n襲われました` : '昨夜は、誰も\n襲われませんでした'}
        </p>
        <p class={g['morningFacts']}>
          <span>
            残り <strong>{screen.players.filter((p) => p.alive).length}</strong> 人
          </span>
          {executed && <span>処刑: {executed.name}</span>}
        </p>
        {lastVote && (
          <details class={s['fold']}>
            <summary>きのうの投票を見る</summary>
            <VoteResult vote={lastVote} />
          </details>
        )}
        <Button variant="primary" onClick={onClose}>
          {screen.day}日目の議論へ
        </Button>
      </div>
    </div>
  );
}
