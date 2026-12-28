import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Link, useLocation, useParams } from 'wouter-preact';
import {
  ASK_ALL,
  DEFAULT_QUESTION,
  openSoloPlay,
  type OpenResult,
  type SoloPlay as Play,
  type SoloScreen,
} from '@app/solo/play';
import { ADVICE_TYPE_LABELS } from '@app/advice/advise';
import { roleLabel, SOLO_ROLES } from '@app/solo/setup';
import { Button, Card, ChatLog, LinkButton, Sheet } from '../components';
import { GameFrame, GameHead, RoundDots } from '../components/GameFrame';
import { Icon } from '../components/Icon';
import { VillageScene } from '../components/Scene';
import { SeatMap } from '../components/SeatMap';
import { SpeechSetup } from '../components/SpeechSetup';
import { useSwipe } from '../components/swipe';
import g from '../components/game.module.css';
import { Page } from './Page';
import { Choose, Face, Morning, People, Said, VoteResult } from './SoloStages';
import s from './play.module.css';

const PHASE: Record<string, string> = {
  setup: '準備',
  night0: '初日の夜',
  morning: '朝',
  day: '議論',
  vote: '投票',
  runoff: '決選投票',
  execution: '処刑',
  night: '夜',
  ended: '終了',
};
const COLOR = { white: '白', black: '黒' } as const;
/** 質問の例（押すと質問の内容に入る。書き換えてよい）。 */
const QUESTION_EXAMPLES = [
  ['誰に投票する？', '誰に投票するつもりですか？'],
  ['誰が怪しい？', '誰がいちばん怪しいと思いますか？'],
  ['役職は？', '役職を持っていますか？'],
  ['その理由は？', 'そう考えた理由を教えてください'],
  ['本物の占い師は？', 'どの占い師が本物だと思いますか？'],
  ['占いの結果は？', '占いや霊能の結果を教えてください'],
] as const;

/** ソロの対戦（UI-05。仕様 6.3・8）。 */
export function SoloPlay() {
  const { id } = useParams<{ id: string }>();
  const [open, setOpen] = useState<OpenResult | 'failed' | undefined>();
  useEffect(() => {
    void openSoloPlay(id).then(setOpen, () => setOpen('failed'));
  }, [id]);
  if (open === undefined) return <Page title="ソロの対戦">{<p role="status">準備しています…</p>}</Page>;
  if (open === 'failed')
    return (
      <Page title="ソロの対戦">
        <p role="alert">対局を開けませんでした。もう一度開いてください。</p>
      </Page>
    );
  if (open.kind === 'missing')
    return (
      <Page title="ソロの対戦">
        <p role="alert">この対局は見つかりません。</p>
        <Link href="/solo/new">新しく始める</Link>
      </Page>
    );
  if (open.kind === 'ended')
    return (
      <Page title="ソロの対戦">
        <p>この対局は終わりました。</p>
        <Link href={`/game/${encodeURIComponent(id)}/review`}>振り返りを見る</Link>
      </Page>
    );
  if (open.kind === 'cannotResume')
    return (
      <Page title="ソロの対戦">
        <p role="alert">この対局は続きから再開できません（保存した進行がありません）。</p>
      </Page>
    );
  return <Board play={open.play} id={id} />;
}

type Picker = 'suspect' | 'question' | 'declareVote' | 'co' | undefined;
const PICKER_TITLE = {
  suspect: '誰を疑う？',
  question: '誰に質問する？',
  declareVote: '誰に投票する？',
  co: '何の役職で CO する？',
};

/** 議論の枠の下端からこれ以内なら、新しい発言に合わせて下へ送る（上を読み返しているときは動かさない）。 */
const FOLLOW_PX = 64;

/**
 * 議論の枠。新しい発言が出るたびに下へ送る（UX-09）。発言は枠の下に順に足されるので、
 * 読み返しているとき（下端から離れているとき）は動かさない。あなたの発言のときは必ず送る。
 * 投票や夜から戻ったときは作り直されるので、必ず下端から始まる。
 */
function ChatFrame({
  chat,
  children,
}: {
  readonly chat: SoloScreen['chat'];
  readonly children: ComponentChildren;
}) {
  const box = useRef<HTMLElement>(null);
  const follow = useRef(true);
  /** 最後にこちらで送った位置。 */
  const sentTo = useRef(0);
  /** そのときの枠の高さ。 */
  const height = useRef(0);
  const count = chat.length;
  const lastIsYou = chat[count - 1]?.you ?? false;
  // すぐに送る（なめらかに送ると、途中で次の発言が来たときに読み返し中と見分けられない）。動きは吹き出しが出す
  const toEnd = () => {
    const el = box.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    sentTo.current = el.scrollTop;
    height.current = el.clientHeight;
    follow.current = true;
  };
  useLayoutEffect(() => {
    // まだ発言がないうちは、上の役職の人数から見せる
    if (count > 0 && (follow.current || lastIsYou)) toEnd();
  }, [count, lastIsYou]);
  // 操作の側の高さが変わって枠が縮んだときも、読み返し中でなければ下端に合わせ直す（UX-11）
  useEffect(() => {
    const el = box.current;
    if (!el || count === 0) return;
    const watch = new ResizeObserver(() => {
      if (follow.current) toEnd();
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [count === 0]);
  const onScroll = () => {
    const el = box.current;
    // 枠の高さが変わって位置がずれただけのときは、読み返しではない（上の ResizeObserver が合わせ直す）
    if (!el || (follow.current && el.clientHeight !== height.current)) return;
    // 送った位置より上へ戻したときだけ、読み返しとみなす。送った直後に次の発言が足されて
    // 下端から離れて見えるだけのとき（こちらの送りがまだ追いついていないとき）は、送り続ける
    const up = el.scrollTop < sentTo.current - 1;
    follow.current = !up || el.scrollHeight - el.scrollTop - el.clientHeight <= FOLLOW_PX;
    if (follow.current) sentTo.current = Math.min(sentTo.current, el.scrollTop);
  };
  return (
    <section aria-label="議論" class={g['chat']} tabIndex={0} ref={box} onScroll={onScroll}>
      <div class={g['chatInner']}>{children}</div>
    </section>
  );
}

function Board({ play, id }: { readonly play: Play; readonly id: string }) {
  const [screen, setScreen] = useState<SoloScreen>(play.screen.value);
  const [picker, setPicker] = useState<Picker>();
  /** 質問の相手を選んだあと、質問の内容を書くところ。 */
  const [asking, setAsking] = useState<{ readonly target: string; readonly name: string } | undefined>();
  const [question, setQuestion] = useState('');
  const [notice, setNotice] = useState('');
  const [text, setText] = useState('');
  const [talkByVoice, setTalkByVoice] = useState(false);
  /** 開いているシート: 顔を押した人・村のようす・議論の読み返し。 */
  const [person, setPerson] = useState<string | undefined>();
  const [about, setAbout] = useState(false);
  const [reading, setReading] = useState(false);
  const [allAdvice, setAllAdvice] = useState(false);
  /** 朝の知らせを見終わった日（開いたときの日の分は出さない）。 */
  const [seenDay, setSeenDay] = useState(play.screen.value.day);
  const [, navigate] = useLocation();
  const board = `/game/${encodeURIComponent(id)}/board`;
  useSwipe(() => navigate(board));
  useEffect(() => play.screen.subscribe(setScreen), [play]);
  const newDay = screen.day > seenDay && screen.awaiting.kind !== 'ended';
  // 書いている途中・シートや朝の知らせを開いている間は、みんなに待ってもらう。画面を離れたときも止める
  const waiting =
    newDay ||
    text.trim() !== '' ||
    picker !== undefined ||
    asking !== undefined ||
    person !== undefined ||
    about ||
    reading;
  useEffect(() => {
    play.hold(waiting);
    return () => play.hold(true);
  }, [play, waiting]);
  const w = screen.awaiting;
  const talk = w.kind === 'talk' && screen.youAlive;
  const choosing = w.kind === 'vote' || w.kind === 'night';
  const voice = talk && talkByVoice ? screen.voice : undefined;
  // 声で話す欄を出している間だけ、マイクを開いておく
  const listening = voice?.ready === true;
  useEffect(() => {
    if (!listening) return;
    play.voiceWake();
    return () => play.voiceRest();
  }, [play, listening]);
  const busy = screen.busy;
  const others = screen.players.filter((p) => !p.you && p.alive);
  const shown = screen.players.find((p) => p.id === person);
  const shownClaim = screen.claims.find((c) => c.by === person);
  const run = (f: () => Promise<void>) => void f().catch(() => undefined);
  const ask = () => {
    if (!asking) return;
    const { target } = asking;
    const body = question;
    setAsking(undefined);
    setQuestion('');
    setNotice('');
    run(() => play.question(target, body));
  };
  /** 相手を選んだあとの行動（顔のシートと、操作のボタンの両方から使う）。 */
  const act = (kind: 'suspect' | 'question' | 'declareVote', target: string, name: string) => {
    setPicker(undefined);
    setPerson(undefined);
    setNotice('');
    if (kind === 'suspect') run(() => play.suspect(target));
    else if (kind === 'declareVote') run(() => play.declareVote(target));
    else {
      setQuestion('');
      setAsking({ target, name: target === ASK_ALL ? 'みんな' : `${name}さん` });
    }
  };
  const correct = () =>
    run(async () => {
      const back = await play.correct();
      if (back !== undefined) setText(back);
      setNotice(
        back !== undefined ? '直前の発言を取り消しました。書き直して送れます' : '直前の発言を取り消しました',
      );
    });
  const portraits = new Map(screen.players.map((p) => [p.id, p.portrait]));
  const lines = screen.chat.map((c) => ({ ...c, speaker: c.name, portrait: portraits.get(c.speaker) }));
  const roles = (
    <Card title={`この村の役職（${screen.playerCount}人）`}>
      <ul class={s['roleCounts']} aria-label="役職の人数">
        {screen.roleCounts.map((r) => (
          <li key={r.role}>
            {r.label} <strong>{r.count}人</strong>
          </li>
        ))}
      </ul>
      <p class={g['muted']}>
        あなたは{screen.yourRoleLabel}です。この中に人狼が
        {screen.roleCounts.find((r) => r.role === 'werewolf')?.count ?? 0}人まぎれています。
      </p>
    </Card>
  );
  const claimText = (c: SoloScreen['claims'][number]) => (
    <>
      <b>{c.label}CO</b> {c.name}
      {c.results.length > 0 && ` → ${c.results.map((r) => `${r.target}${COLOR[r.result]}`).join('・')}`}
    </>
  );

  return (
    <GameFrame title="ソロの対戦" fit>
      <GameHead
        links={[
          { href: board, label: '盤面', icon: 'board' },
          { href: `/game/${encodeURIComponent(id)}/log`, label: 'ログ', icon: 'log' },
        ]}
      >
        <strong>
          {screen.day}日目・{PHASE[screen.phase] ?? screen.phase}
          {screen.mode === 'practice' && <small> 練習</small>}
        </strong>
        {w.kind === 'talk' && (
          <RoundDots round={Math.min(screen.round + 1, screen.rounds)} rounds={screen.rounds} />
        )}
        <span class={s['role']}>あなたは{screen.yourRoleLabel}</span>
        {screen.mates.length > 0 && <span class={g['muted']}>仲間: {screen.mates.join('・')} </span>}
      </GameHead>

      {choosing ? (
        <Choose
          key={`${w.kind}:${screen.day}:${w.candidates.join()}`}
          screen={screen}
          onDecide={(c) => run(() => (w.kind === 'vote' ? play.vote(c) : play.night(c)))}
          onReadBack={() => setReading(true)}
          onBack={screen.canBackToTalk ? () => run(() => play.backToTalk()) : undefined}
        />
      ) : (
        <>
          <People screen={screen} onPick={setPerson} />
          <button type="button" class={g['summary']} aria-haspopup="dialog" onClick={() => setAbout(true)}>
            <span>
              {screen.claims.length === 0
                ? 'まだ誰も名乗っていません'
                : screen.claims.map((c) => (
                    <span key={c.by} class={g['claim']}>
                      {claimText(c)}
                    </span>
                  ))}
            </span>
            <span class={g['more']}>
              村のようす
              <Icon name="next" size={16} />
            </span>
          </button>
          <ChatFrame chat={screen.chat}>
            {screen.day <= 1 && <div class={g['intro']}>{roles}</div>}
            {screen.chat.length === 0 && <p class={g['muted']}>まだ発言はありません。</p>}
            {screen.reader && screen.reader.kind !== 'ready' && screen.reader.kind !== 'muted' && (
              <p class={g['muted']} role="status">
                {screen.reader.kind === 'device'
                  ? 'CPU の声を用意できなかったので、端末の声で読み上げます。'
                  : screen.reader.downloadBytes
                    ? 'CPU の声を保存しています（約10MB。はじめの1回だけ）…'
                    : 'CPU の声を用意しています…'}
              </p>
            )}
            <ChatLog label="議論のログ" bubbles items={lines} />
            {talk && screen.canCorrect && !busy && (
              <div class={g['correct']}>
                <Button variant="ghost" onClick={correct}>
                  訂正
                </Button>
              </div>
            )}
            {screen.talkOver && (
              <p class={g['muted']} role="status">
                議論はここまでです。言い残したことがなければ、投票に移ります。
              </p>
            )}
            {w.kind === 'ended' && screen.lastVote && <VoteResult vote={screen.lastVote} />}
          </ChatFrame>
          {screen.reader?.kind === 'muted' && (
            <p class={g['muted']} role="status">
              音を出せなくなりました。画面のどこかを押すと、また話します。
            </p>
          )}
          {screen.pending.length > 0 && (
            <div class={s['pendingList']}>
              {screen.pending.map((p) => (
                <div key={p.id} class={s['confirm']} role="group" aria-label="確認">
                  <span>これは{p.label}ですか？</span>
                  <Button onClick={() => run(() => play.confirm(p.id, true))}>はい</Button>
                  <Button variant="ghost" onClick={() => run(() => play.confirm(p.id, false))}>
                    いいえ
                  </Button>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {w.kind === 'talk' && (
        <div class={g['dock']}>
          {screen.advices.length > 0 && (
            <section class={g['advice']} aria-label="アドバイス" aria-live="polite">
              <div>
                {screen.advices.map((a, i) => (
                  <p key={a.id} hidden={i > 0 && !allAdvice}>
                    <b>{ADVICE_TYPE_LABELS[a.type]}</b> {a.text}
                  </p>
                ))}
              </div>
              {screen.advices.length > 1 && (
                <button type="button" aria-expanded={allAdvice} onClick={() => setAllAdvice((v) => !v)}>
                  {allAdvice ? 'たたむ' : `ほか${screen.advices.length - 1}件`}
                </button>
              )}
            </section>
          )}
          {talk && (
            <section aria-label="発言する" class={g['stack']}>
              {notice && (
                <p class={g['muted']} role="status">
                  {notice}
                </p>
              )}
              {screen.unreported.length > 0 && (
                <Button disabled={busy} onClick={() => run(() => play.report())}>
                  {`結果報告（${screen.unreported.map((r) => `${r.target}${COLOR[r.result]}`).join('・')}）`}
                </Button>
              )}
              {voice && (
                <section aria-label="音声入力" class={s['voice']} data-voice>
                  {/* 録音中・聞き取れないときの文は説明と同じ場所に出す（行が増え減りすると、押すたびに下端が動く。UX-13） */}
                  <div class={s['voiceHint']}>
                    <p
                      class={g['muted']}
                      data-off={voice.recording || voice.hearing || voice.notice ? 'true' : undefined}
                    >
                      押して話します。人の方へ滑らせると、その人への質問になります。
                    </p>
                    {voice.recording && (
                      <p role="status" class={g['muted']}>
                        端末内で処理中・保存しません
                      </p>
                    )}
                    {voice.hearing && (
                      <p role="status" class={g['muted']}>
                        話した言葉を文字にしています…
                      </p>
                    )}
                    {!voice.recording && voice.notice && <p role="alert">{voice.notice}</p>}
                  </div>
                  <SpeechSetup state={voice.speech} onPrepare={() => run(() => play.voicePrepare())} />
                  <SeatMap
                    seats={voice.seats}
                    players={screen.players.map((p) => ({
                      id: p.id,
                      name: p.name,
                      alive: p.alive,
                      ...(p.you ? { you: true } : {}),
                    }))}
                    next={[]}
                    recording={voice.recording}
                    speaker={voice.target}
                    awaitingSpeaker={false}
                    // 押している途中で止めると、指を離したことが届かない（UX-31）
                    voiceOff={!voice.recording && (!voice.ready || busy)}
                    onStart={() => play.voicePress()}
                    onSpeaker={(t) => play.voiceTarget(t)}
                    onEnd={() => run(() => play.voiceRelease())}
                    onAssign={() => undefined}
                    onReassign={() => undefined}
                  />
                </section>
              )}
              <div class={g['inputRow']}>
                {voice ? (
                  <Button variant="ghost" aria-expanded={true} onClick={() => setTalkByVoice(false)}>
                    音声入力をやめる
                  </Button>
                ) : (
                  <>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const t = text;
                        setText('');
                        setNotice('');
                        run(() => play.sayText(t));
                      }}
                    >
                      <label>
                        <span class={s['visuallyHidden']}>自由に発言する</span>
                        <input
                          type="text"
                          value={text}
                          placeholder="自由に発言する"
                          onInput={(e) => setText(e.currentTarget.value)}
                          disabled={busy}
                        />
                      </label>
                      <Button type="submit" disabled={busy || text.trim() === ''}>
                        送る
                      </Button>
                    </form>
                    {screen.voice && (
                      <Button aria-expanded={false} onClick={() => setTalkByVoice(true)}>
                        <Icon name="mic" size={20} />
                        音声入力
                      </Button>
                    )}
                  </>
                )}
              </div>
              <div class={g['chips']}>
                <Button disabled={busy} onClick={() => setPicker('co')}>
                  CO
                </Button>
                <Button disabled={busy} onClick={() => setPicker('suspect')}>
                  疑う
                </Button>
                <Button disabled={busy} onClick={() => setPicker('question')}>
                  質問
                </Button>
                <Button disabled={busy} onClick={() => setPicker('declareVote')}>
                  投票先
                </Button>
              </div>
            </section>
          )}
          {screen.stuck && (
            <p role="alert" class={g['startHint']}>
              話が進んでいません。もう一度「みんなの話を聞く」を押しても進まないときは、ページを読み込み直してください。続きから遊べます。
            </p>
          )}
          {/* 話が止まっていて、だれも答えていない間は、始め方を示す（UX-31）。音声入力の間は画面の長さを変えない（UX-13） */}
          {!screen.flowing && !screen.stuck && !voice && (screen.chat.at(-1)?.you ?? true) && (
            <p class={`${g['muted']} ${g['startHint']}`}>
              「みんなの話を聞く」で話し合いが{screen.chat.every((c) => c.you) ? '始まります' : '続きます'}
            </p>
          )}
          <div class={g['advance']}>
            <Button disabled={busy} onClick={() => run(() => play.toVote())}>
              投票へ
            </Button>
            {screen.flowing ? (
              <Button onClick={() => play.setFlowing(false)}>話を止める</Button>
            ) : (
              <Button variant="primary" onClick={() => play.setFlowing(true)}>
                みんなの話を聞く
              </Button>
            )}
          </div>
        </div>
      )}

      {w.kind === 'auto' && (
        <div class={g['dock']}>
          <p class={g['muted']} role="status">
            進行中…
          </p>
        </div>
      )}

      {w.kind === 'ended' && (
        <>
          <div class={g['banner']}>
            <VillageScene time={w.winner === 'village' ? 'dawn' : 'night'} />
          </div>
          <div class={g['dock']}>
            <Card title="ゲーム終了">
              <p>{w.winner === 'village' ? '村人陣営' : '人狼陣営'}の勝ちです。</p>
              <div class={s['buttons']}>
                <LinkButton href={`/game/${encodeURIComponent(id)}/review`}>振り返りを見る</LinkButton>
                <LinkButton href="/solo/new">もう一度遊ぶ</LinkButton>
              </div>
            </Card>
          </div>
        </>
      )}

      {newDay && <Morning screen={screen} onClose={() => setSeenDay(screen.day)} />}

      <Sheet open={shown !== undefined} title={shown?.name ?? ''} onClose={() => setPerson(undefined)}>
        {shown && (
          <div class={g['profile']}>
            <div class={g['profileHead']}>
              <Face player={shown} size={72} />
              <div>
                <p>{shown.alive ? '生存' : '死亡'}</p>
                {screen.revealedRoles?.[shown.id] && <p>{roleLabel(screen.revealedRoles[shown.id]!)}</p>}
                {screen.wolf && <p>人狼度 {Math.round((screen.wolf[shown.id] ?? 0) * 100)}%</p>}
                {shownClaim && <p>{claimText(shownClaim)}</p>}
              </div>
            </div>
            <Said chat={screen.chat} id={shown.id} day={screen.day} />
            <div class={g['stack']}>
              {talk && shown.alive && (
                <>
                  <Button disabled={busy} onClick={() => act('question', shown.id, shown.name)}>
                    質問する
                  </Button>
                  <Button disabled={busy} onClick={() => act('suspect', shown.id, shown.name)}>
                    疑う
                  </Button>
                  <Button disabled={busy} onClick={() => act('declareVote', shown.id, shown.name)}>
                    投票先に挙げる
                  </Button>
                </>
              )}
              <Button variant="ghost" onClick={() => setPerson(undefined)}>
                閉じる
              </Button>
            </div>
          </div>
        )}
      </Sheet>

      <Sheet open={about} title="村のようす" onClose={() => setAbout(false)}>
        <div class={g['profile']}>
          {screen.claims.length === 0 ? (
            <p class={g['muted']}>まだ誰も名乗っていません。</p>
          ) : (
            <ul class={g['villageList']} aria-label="名乗っている人">
              {screen.claims.map((c) => (
                <li key={c.by} class={g['claim']}>
                  {claimText(c)}
                </li>
              ))}
            </ul>
          )}
          {screen.lastVote && <VoteResult vote={screen.lastVote} />}
          {roles}
          <Button onClick={() => setAbout(false)}>閉じる</Button>
        </div>
      </Sheet>

      <Sheet open={reading} title="ここまでの議論" onClose={() => setReading(false)}>
        <div class={g['profile']}>
          <ChatLog label="議論のログ" bubbles items={lines} />
          <Button onClick={() => setReading(false)}>閉じる</Button>
        </div>
      </Sheet>

      <Sheet
        open={picker !== undefined}
        title={picker ? PICKER_TITLE[picker] : ''}
        onClose={() => setPicker(undefined)}
      >
        {picker === 'co' && (
          <div class={s['buttons']}>
            {SOLO_ROLES.filter((r) => r !== 'villager' && r !== 'werewolf' && r !== 'madman').map((r) => (
              <Button
                key={r}
                onClick={() => {
                  setPicker(undefined);
                  run(() => play.co(r));
                }}
              >
                {roleLabel(r)}
              </Button>
            ))}
          </div>
        )}
        {picker && picker !== 'co' && (
          <div class={g['stack']}>
            {picker === 'question' && <Button onClick={() => act(picker, ASK_ALL, '')}>みんな</Button>}
            <div class={g['faces']}>
              {others.map((p) => (
                <button key={p.id} type="button" class={g['face']} onClick={() => act(picker, p.id, p.name)}>
                  <Face player={p} size={56} />
                  {p.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </Sheet>

      <Sheet
        open={asking !== undefined}
        title={asking ? `${asking.name}への質問` : ''}
        onClose={() => setAsking(undefined)}
      >
        <form
          class={s['ask']}
          onSubmit={(e) => {
            e.preventDefault();
            ask();
          }}
        >
          <fieldset class={s['examples']}>
            <legend class={s['muted']}>質問の例（押すと下に入ります）</legend>
            <div class={s['buttons']}>
              {QUESTION_EXAMPLES.map(([label, body]) => (
                <Button key={label} variant="ghost" onClick={() => setQuestion(body)}>
                  {label}
                </Button>
              ))}
            </div>
          </fieldset>
          <label class={s['field']}>
            質問の内容
            <textarea
              rows={2}
              value={question}
              placeholder={DEFAULT_QUESTION}
              onInput={(e) => setQuestion(e.currentTarget.value)}
            />
          </label>
          <div class={s['buttons']}>
            <Button type="submit" variant="primary" disabled={busy}>
              質問する
            </Button>
            <Button
              onClick={() => {
                setAsking(undefined);
                setPicker('question');
              }}
            >
              相手を選び直す
            </Button>
          </div>
        </form>
      </Sheet>
    </GameFrame>
  );
}
