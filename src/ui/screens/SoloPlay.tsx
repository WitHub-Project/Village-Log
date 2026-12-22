import { useEffect, useRef, useState } from 'preact/hooks';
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
import { Avatar, Button, Card, ChatLog, ScreenSwitch, Sheet, Tag } from '../components';
import { SeatMap } from '../components/SeatMap';
import { SpeechSetup } from '../components/SpeechSetup';
import { useSwipe } from '../components/swipe';
import { Page } from './Page';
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
const NIGHT_ACTION = { attack: '襲撃する人', divine: '占う人', guard: '守る人' } as const;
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

type ChatPlace = 'board' | 'text' | 'voice';

/**
 * iPhone の Safari は、ページの下端で跳ね返る（ゴムのように伸びる）と下のアドレスバーを広げ直す。
 * ソロの対戦の間だけ、ページ全体の跳ね返りを止める（UX-10。バーそのものはブラウザが決めるので、止められるのは跳ね返りだけ）。
 */
function useNoBottomBounce() {
  useEffect(() => {
    const root = document.documentElement;
    root.dataset['noBounce'] = 'true';
    return () => {
      delete root.dataset['noBounce'];
    };
  }, []);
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
 * 議論の枠を、新しい発言が出るたびに下へ送る（UX-09）。発言は枠の下に順に足されるので、
 * 読み返しているとき（下端から離れているとき）は動かさない。あなたの発言のときは必ず送る。
 */
function useFollowChat(chat: SoloScreen['chat'], place: string) {
  const box = useRef<HTMLElement>(null);
  const follow = useRef(true);
  const count = chat.length;
  const lastIsYou = chat[count - 1]?.you ?? false;
  const shownAt = useRef(place);
  /** 最後にこちらで送った位置。 */
  const sentTo = useRef(0);
  useEffect(() => {
    const el = box.current;
    // 枠が別の場所（入力欄の上など）へ移ったときは作り直されるので、必ず下まで送る（UX-10）
    const moved = shownAt.current !== place;
    shownAt.current = place;
    if (!el || !(moved || follow.current || lastIsYou)) return;
    // すぐに送る（なめらかに送ると、途中で次の発言が来たときに読み返し中と見分けられない）。動きは吹き出しが出す
    el.scrollTop = el.scrollHeight;
    sentTo.current = el.scrollTop;
    follow.current = true;
  }, [count, lastIsYou, place]);
  const onScroll = () => {
    const el = box.current;
    if (!el) return;
    // 送った位置より上へ戻したときだけ、読み返しとみなす。送った直後に次の発言が足されて
    // 下端から離れて見えるだけのとき（こちらの送りがまだ追いついていないとき）は、送り続ける
    const up = el.scrollTop < sentTo.current - 1;
    follow.current = !up || el.scrollHeight - el.scrollTop - el.clientHeight <= FOLLOW_PX;
    if (follow.current) sentTo.current = Math.min(sentTo.current, el.scrollTop);
  };
  return { box, onScroll };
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
  const [, navigate] = useLocation();
  const board = `/game/${encodeURIComponent(id)}/board`;
  useSwipe(() => navigate(board));
  useEffect(() => play.screen.subscribe(setScreen), [play]);
  useNoBottomBounce();
  const w = screen.awaiting;
  const talk = w.kind === 'talk' && screen.youAlive;
  /** 議論の枠を出す場所。あなたの番は、使っている入力（手入力か声）のすぐ上に浮かせて出す（UX-10）。 */
  const chatAt: ChatPlace = !talk ? 'board' : talkByVoice && screen.voice ? 'voice' : 'text';
  const follow = useFollowChat(screen.chat, chatAt);
  // 声で話す欄を出している間だけ、マイクを開いておく
  const listening = talk && talkByVoice && screen.voice?.ready === true;
  useEffect(() => {
    if (!listening) return;
    play.voiceWake();
    return () => play.voiceRest();
  }, [play, listening]);
  const busy = screen.busy;
  const others = screen.players.filter((p) => !p.you && p.alive);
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
  const when = `${screen.day}日目・${PHASE[screen.phase] ?? screen.phase}${
    w.kind === 'talk' ? `（${screen.round + 1}/${screen.rounds}ラウンド）` : ''
  }`;
  /** 議論の枠と、その下のいまの状況（日目・ラウンド・あなたの役職。UX-10）。 */
  const chatBox = (
    <div class={chatAt === 'board' ? s['chatFrame'] : `${s['chatFrame']} ${s['chatPopup']}`} data-at={chatAt}>
      <section aria-label="議論" class={s['chat']} tabIndex={0} ref={follow.box} onScroll={follow.onScroll}>
        {screen.chat.length === 0 ? <p class={s['muted']}>まだ発言はありません。</p> : null}
        <ChatLog label="議論のログ" bubbles items={screen.chat.map((c) => ({ ...c, speaker: c.name }))} />
      </section>
      <p class={s['chatStatus']}>
        <span>{when}</span>
        <Tag tone="advice">あなたは{screen.yourRoleLabel}</Tag>
      </p>
    </div>
  );
  const correct = () =>
    run(async () => {
      const back = await play.correct();
      if (back !== undefined) setText(back);
      setNotice(
        back !== undefined ? '直前の発言を取り消しました。書き直して送れます' : '直前の発言を取り消しました',
      );
    });

  return (
    <Page title="ソロの対戦">
      <ScreenSwitch
        links={[
          { href: board, label: '盤面へ →（左へスワイプ）' },
          { href: `/game/${encodeURIComponent(id)}/log`, label: 'ログ' },
        ]}
      />
      <section class={s['status']} aria-label="いまの状況">
        <span>{when}</span>
        <Tag tone="advice">あなたは{screen.yourRoleLabel}</Tag>
        {screen.mode === 'practice' && <Tag>練習</Tag>}
        {screen.mates.length > 0 && <span class={s['muted']}>仲間: {screen.mates.join('・')}</span>}
        {busy && <span class={s['muted']}>進行中…</span>}
        {screen.day > 1 && (
          <span class={s['muted']}>
            配役: {screen.roleCounts.map((r) => `${r.label}${r.count}`).join('・')}
          </span>
        )}
      </section>

      {screen.day <= 1 && (
        <Card title={`この村の役職（${screen.playerCount}人）`}>
          <ul class={s['roleCounts']} aria-label="役職の人数">
            {screen.roleCounts.map((r) => (
              <li key={r.role}>
                {r.label} <strong>{r.count}人</strong>
              </li>
            ))}
          </ul>
          <p class={s['muted']}>
            あなたは{screen.yourRoleLabel}です。この中に人狼が
            {screen.roleCounts.find((r) => r.role === 'werewolf')?.count ?? 0}人まぎれています。
          </p>
        </Card>
      )}

      <ul class={s['seats']} aria-label="プレイヤー">
        {screen.players.map((p) => (
          <li key={p.id} class={p.alive ? '' : s['dead']}>
            {p.portrait ? (
              <Avatar src={p.portrait} name="" personality={p.personality} size={44} />
            ) : (
              <span class={s['you']} aria-hidden="true">
                私
              </span>
            )}
            <span>
              {p.name}
              {!p.alive && <span class={s['muted']}>（死亡）</span>}
              {screen.revealedRoles?.[p.id] && (
                <span class={s['muted']}>・{roleLabel(screen.revealedRoles[p.id]!)}</span>
              )}
            </span>
            {screen.wolf && !p.you && (
              <meter
                min={0}
                max={1}
                value={screen.wolf[p.id] ?? 0}
                aria-label={`${p.name}の人狼度 ${Math.round((screen.wolf[p.id] ?? 0) * 100)}%`}
              />
            )}
          </li>
        ))}
      </ul>

      {chatAt === 'board' && chatBox}

      {screen.pending.map((p) => (
        <div key={p.id} class={s['confirm']} role="group" aria-label="確認">
          <span>これは{p.label}ですか？</span>
          <Button onClick={() => run(() => play.confirm(p.id, true))}>はい</Button>
          <Button variant="ghost" onClick={() => run(() => play.confirm(p.id, false))}>
            いいえ
          </Button>
        </div>
      ))}

      {talk && (
        <Card title="発言する">
          <p class={s['muted']}>
            {busy
              ? 'みんなが話しています…'
              : `あなたの番です。話すことを選ぶか書いてください。質問すると相手がすぐ答えます。「次へ」でみんなが順に話します（${screen.round + 1}/${screen.rounds}ラウンド）。`}
          </p>
          <div class={s['buttons']}>
            <Button disabled={busy} onClick={() => setPicker('co')}>
              CO
            </Button>
            <Button
              disabled={busy || screen.unreported.length === 0}
              onClick={() => run(() => play.report())}
            >
              結果報告
              {screen.unreported.length > 0 &&
                `（${screen.unreported.map((r) => `${r.target}${COLOR[r.result]}`).join('・')}）`}
            </Button>
            <Button disabled={busy} onClick={() => setPicker('suspect')}>
              〇〇を疑う
            </Button>
            <Button disabled={busy} onClick={() => setPicker('question')}>
              〇〇に質問
            </Button>
            <Button disabled={busy} onClick={() => setPicker('declareVote')}>
              投票先を言う
            </Button>
            <Button disabled={busy || !screen.canCorrect} onClick={correct}>
              訂正
            </Button>
          </div>
          {notice && (
            <p class={s['muted']} role="status">
              {notice}
            </p>
          )}
          {chatAt === 'text' && chatBox}
          <form
            class={s['input']}
            onSubmit={(e) => {
              e.preventDefault();
              const t = text;
              setText('');
              setNotice('');
              run(() => play.sayText(t));
            }}
          >
            <label class={s['grow']}>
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
            <Button variant="ghost" aria-expanded={talkByVoice} onClick={() => setTalkByVoice((v) => !v)}>
              {talkByVoice ? '声で話すのをやめる' : '声で話す'}
            </Button>
          )}
        </Card>
      )}

      {talk && screen.voice && talkByVoice && (
        <section aria-label="声で話す" class={s['voice']}>
          <p class={s['muted']}>
            押して話します。質問したい人の方へ滑らせるとその人への質問、滑らせなければ全員への発言です。
          </p>
          <SpeechSetup state={screen.voice.speech} onPrepare={() => run(() => play.voicePrepare())} />
          {screen.voice.recording && (
            <p role="status" class={s['muted']}>
              端末内で処理中・保存しません
            </p>
          )}
          {screen.voice.notice && <p role="alert">{screen.voice.notice}</p>}
          {chatAt === 'voice' && chatBox}
          <SeatMap
            seats={screen.voice.seats}
            players={screen.players.map((p) => ({
              id: p.id,
              name: p.name,
              alive: p.alive,
              ...(p.you ? { you: true } : {}),
            }))}
            next={[]}
            recording={screen.voice.recording}
            speaker={screen.voice.target}
            awaitingSpeaker={false}
            voiceOff={!screen.voice.ready || busy}
            onStart={() => play.voicePress()}
            onSpeaker={(t) => play.voiceTarget(t)}
            onEnd={() => run(() => play.voiceRelease())}
            onAssign={() => undefined}
            onReassign={() => undefined}
          />
        </section>
      )}

      {screen.advices.length > 0 && (
        <section class={s['advice']} aria-label="アドバイス" aria-live="polite">
          {screen.advices.map((a) => (
            <p key={a.id}>
              <Tag tone="advice">{ADVICE_TYPE_LABELS[a.type]}</Tag> {a.text}
            </p>
          ))}
        </section>
      )}

      {w.kind === 'talk' && (
        <div class={s['advance']}>
          <Button disabled={busy} onClick={() => run(() => play.toVote())}>
            投票へ
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => run(() => play.next())}>
            次へ
          </Button>
        </div>
      )}

      {screen.lastVote &&
        (screen.lastVote.day === screen.day ||
          (screen.lastVote.day === screen.day - 1 && screen.round === 0)) && (
          <Card title={`${screen.lastVote.day}日目の${screen.lastVote.runoff ? '決選投票' : '投票'}の結果`}>
            <ul class={s['tally']} aria-label="票数">
              {screen.lastVote.tally.map((t) => (
                <li key={t.name}>
                  {t.name}: {t.count}票
                </li>
              ))}
            </ul>
            <ul class={s['ballots']} aria-label="全員の投票先">
              {screen.lastVote.ballots.map((b) => (
                <li key={b.by}>
                  {b.by} → {b.target}
                </li>
              ))}
            </ul>
            {screen.lastVote.executed && <p>{screen.lastVote.executed}さんが処刑されました。</p>}
          </Card>
        )}

      {(w.kind === 'vote' || w.kind === 'night') && (
        <Card title={w.kind === 'vote' ? '投票する人を選ぶ' : `${NIGHT_ACTION[w.action]}を選ぶ`}>
          {w.kind === 'night' && w.action === 'attack' && screen.wishes.length > 0 && (
            <ul class={s['wishes']} aria-label="仲間の希望">
              {screen.wishes.map((x) => (
                <li key={x.mate}>
                  {x.mate}の希望: {x.target}
                </li>
              ))}
            </ul>
          )}
          <div class={s['buttons']}>
            {w.candidates.map((c) => {
              const p = screen.players.find((x) => x.id === c);
              return (
                <Button
                  key={c}
                  disabled={busy}
                  onClick={() => run(() => (w.kind === 'vote' ? play.vote(c) : play.night(c)))}
                >
                  {p?.name ?? c}
                </Button>
              );
            })}
          </div>
        </Card>
      )}

      {w.kind === 'ended' && (
        <Card title="ゲーム終了">
          <p>{w.winner === 'village' ? '村人陣営' : '人狼陣営'}の勝ちです。</p>
          <Link href={`/game/${encodeURIComponent(id)}/review`}>振り返りを見る</Link>
        </Card>
      )}

      <Sheet
        open={picker !== undefined}
        title={picker ? PICKER_TITLE[picker] : ''}
        onClose={() => setPicker(undefined)}
      >
        <div class={s['buttons']}>
          {picker === 'co'
            ? SOLO_ROLES.filter((r) => r !== 'villager' && r !== 'werewolf' && r !== 'madman').map((r) => (
                <Button
                  key={r}
                  onClick={() => {
                    setPicker(undefined);
                    run(() => play.co(r));
                  }}
                >
                  {roleLabel(r)}
                </Button>
              ))
            : [
                ...(picker === 'question' ? [{ id: ASK_ALL, name: 'みんな' }] : []),
                ...others.map((p) => ({ id: p.id, name: p.name })),
              ].map((p) => (
                <Button
                  key={p.id}
                  onClick={() => {
                    const kind = picker;
                    setPicker(undefined);
                    setNotice('');
                    if (kind === 'suspect') run(() => play.suspect(p.id));
                    else if (kind === 'question') {
                      setQuestion('');
                      setAsking({ target: p.id, name: p.id === ASK_ALL ? 'みんな' : `${p.name}さん` });
                    } else if (kind === 'declareVote') run(() => play.declareVote(p.id));
                  }}
                >
                  {p.name}
                </Button>
              ))}
        </div>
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
    </Page>
  );
}
