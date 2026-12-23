import { useEffect, useState } from 'preact/hooks';
import { Link, useParams } from 'wouter-preact';
import {
  openRealPlay,
  switchToLight,
  type ManualInput,
  type RealOpen,
  type RealPlay as Play,
  type RealScreen,
} from '@app/real/play';
import { REAL_ROLES, roleLabel } from '@app/real/setup';
import { canCorrect, NO_PICK, pressCorrect, type VotePick } from '@app/real/votecircle';
import { Button, ChatLog, Sheet, Tag } from '../components';
import { SeatMap } from '../components/SeatMap';
import { VoteMap } from '../components/VoteMap';
import { SpeechSetup } from '../components/SpeechSetup';
import { GameFrame, GameHead, HeadButton } from '../components/GameFrame';
import { Icon } from '../components/Icon';
import g from '../components/game.module.css';
import { Page } from './Page';
import s from './play.module.css';

type Manual = ManualInput['kind'];
const MANUAL_LABEL: Record<Manual, string> = {
  co: 'CO',
  divine: '占い結果',
  medium: '霊能結果',
  vote: '投票',
  execute: '処刑',
  attack: '襲撃',
};

/** リアルのプレイ画面（REAL-06。仕様 2.1・2.3・8・8.1）。 */
export function RealPlay() {
  const { id } = useParams<{ id: string }>();
  const [open, setOpen] = useState<RealOpen | 'failed' | undefined>();
  useEffect(() => {
    void openRealPlay(id).then(setOpen, () => setOpen('failed'));
  }, [id]);
  if (open === undefined) return <Page title="リアルの村">{<p role="status">準備しています…</p>}</Page>;
  if (open === 'failed')
    return (
      <Page title="リアルの村">
        <p role="alert">村を開けませんでした。もう一度開いてください。</p>
      </Page>
    );
  if (open.kind === 'missing')
    return (
      <Page title="リアルの村">
        <p role="alert">この村は見つかりません。</p>
        <Link href="/real/new">新しく始める</Link>
      </Page>
    );
  return (
    <Table
      play={open.play}
      id={id}
      onLight={() => void switchToLight(id).then(setOpen, () => setOpen('failed'))}
    />
  );
}

function Table({
  play,
  id,
  onLight,
}: {
  readonly play: Play;
  readonly id: string;
  readonly onLight: () => void;
}) {
  const [screen, setScreen] = useState<RealScreen>(play.screen.value);
  const [manual, setManual] = useState<Manual | undefined>();
  /** 開いているシート: 手で記録するものを選ぶ・この画面の設定。 */
  const [sheet, setSheet] = useState<'manual' | 'settings' | undefined>();
  useEffect(() => play.screen.subscribe(setScreen), [play]);
  useEffect(() => {
    play.setOnScreen(true);
    return () => play.setOnScreen(false);
  }, [play]);
  const v = screen.view;
  /** 投票の段階で、円を投票と会話のどちらに使うか（選ぶまでは投票。UX-17）。 */
  const [circle, setCircle] = useState<'vote' | 'talk' | undefined>();
  useEffect(() => setCircle(undefined), [v.day, v.phase]);
  const inVote = v.phase === 'vote';
  // 話した人の席のタップを待っている間は、先にそれを済ませる
  const voting = inVote && !v.recording && (circle ?? (v.awaitingSpeaker ? 'talk' : 'vote')) === 'vote';
  /** 投票の円で選んでいるもの。段階が変わるか、話すほうの円に切り替えたら選び直す（UX-19）。 */
  const [pick, setPick] = useState<VotePick>(NO_PICK);
  useEffect(() => setPick(NO_PICK), [v.day, v.phase, voting]);
  const votes = new Map(v.votes.map((x) => [x.by, x.target]));
  const voiceOff = screen.light || !screen.voice || screen.speech.kind !== 'ready';
  const run = (f: () => Promise<void>) => void f().catch(() => undefined);
  const gid = encodeURIComponent(id);
  const canVoice = !screen.light && screen.speech.kind !== 'failed';
  const manualButtons = (
    <div class={s['manual']} role="group" aria-label="手入力">
      {(Object.keys(MANUAL_LABEL) as Manual[]).map((k) => (
        <Button
          key={k}
          variant="ghost"
          onClick={() => {
            setSheet(undefined);
            setManual(k);
          }}
        >
          {MANUAL_LABEL[k]}
        </Button>
      ))}
    </div>
  );
  const last = [...v.lines].reverse().find((l) => l.speaker && l.name !== '手入力');

  return (
    <GameFrame title="リアルの村">
      <div class={s['table']} data-dim={screen.dim ? 'true' : undefined}>
        <GameHead
          links={[
            { href: `/game/${gid}/board`, label: '盤面', icon: 'board' },
            { href: `/game/${gid}/log`, label: 'ログ', icon: 'log' },
          ]}
          end={
            <HeadButton icon="settings" onClick={() => setSheet('settings')}>
              設定
            </HeadButton>
          }
        >
          <strong>{screen.title}</strong>
          {v.recording ? (
            <span role="status" class={g['muted']}>
              端末内で処理中・保存しません
            </span>
          ) : (
            <span class={g['muted']}>{screen.mode === 'recorder' ? '記録係' : '支援'}</span>
          )}
        </GameHead>

        {(v.pending.length > 0 || v.undoable.length > 0) && (
          <section aria-label="確認待ち" class={s['pendingList']}>
            {v.pending.map((p) => (
              <div key={p.factId} class={s['confirm']} role="group" aria-label={`確認: ${p.label}`}>
                <span>{p.label}</span>
                <Button onClick={() => run(() => play.confirm(p.factId, true))}>確定</Button>
                <Button variant="ghost" onClick={() => run(() => play.confirm(p.factId, false))}>
                  違う
                </Button>
              </div>
            ))}
            {v.undoable.map((u) => (
              <div key={u.factId} class={s['confirm']} role="group" aria-label={`自動で確定: ${u.label}`}>
                <span>{u.label}（自動で確定）</span>
                <Button variant="ghost" onClick={() => run(() => play.undo(u.factId))}>
                  取り消す
                </Button>
              </div>
            ))}
          </section>
        )}

        {screen.suggestLight && (
          <section aria-label="電池" class={s['confirm']}>
            <span>電池が少なくなっています。手入力だけの軽量モードにすると長持ちします。</span>
            <Button onClick={onLight}>軽量モードにする</Button>
            <Button variant="ghost" onClick={() => play.dismissLight()}>
              今はしない
            </Button>
          </section>
        )}
        <section aria-label="通知" aria-live="polite" class={s['notices']} data-voting={voting} tabIndex={0}>
          {screen.noticeText && (
            <p role="alert" class={s['mishear']}>
              {screen.noticeText}
            </p>
          )}
          {screen.notifications.map((n) => (
            <p key={n.id} class={n.kind === 'contradiction' ? s['noticeContradiction'] : s['noticeAdvice']}>
              <Tag tone={n.kind === 'contradiction' ? 'contradiction' : 'advice'}>
                {n.kind === 'contradiction' ? '矛盾' : (n.tag ?? 'アドバイス')}
              </Tag>{' '}
              {n.text}
            </p>
          ))}
        </section>

        {voting ? (
          <div class={s['votes']}>
            <VoteMap
              seats={screen.seats}
              players={screen.players}
              votes={votes}
              rotation={screen.rotation}
              pick={pick}
              onPick={setPick}
              onRecord={(by, target) => run(() => play.manual({ kind: 'vote', by, target }))}
              onCorrect={(by, target) => run(() => play.correctVote(by, target))}
            />
          </div>
        ) : (
          <div class={s['seats']}>
            <SeatMap
              seats={screen.seats}
              players={screen.players}
              next={v.next}
              recording={v.recording}
              speaker={v.speaker}
              awaitingSpeaker={v.awaitingSpeaker}
              voiceOff={voiceOff}
              rotation={screen.rotation}
              onHold={(on) => play.hold(on)}
              {...(last
                ? { lastCard: { text: last.text, ...(last.speaker ? { speaker: last.speaker } : {}) } }
                : {})}
              onStart={(sp) => {
                if (inVote) setCircle('talk');
                play.press(sp);
              }}
              onSpeaker={(sp) => play.setSpeaker(sp)}
              onEnd={() => play.release()}
              onAssign={(seat) => play.assign(seat)}
              onReassign={(seat) => last && play.reassign(last.id, seat)}
            />
          </div>
        )}
        <div class={s['tapHint']}>
          {!voting && v.awaitingSpeaker && <p class={s['muted']}>話した人の席をタップしてください。</p>}
          {inVote && (
            <div class={s['voteTools']}>
              {voting && (
                <Button
                  key="correct"
                  variant="ghost"
                  disabled={!canCorrect(pick, votes)}
                  onClick={() => setPick(pressCorrect(pick, votes))}
                >
                  {pick.step === 'fixWho' || pick.step === 'fixTo' ? '訂正をやめる' : '訂正'}
                </Button>
              )}
              {!(voting && voiceOff) && (
                <Button key="switch" variant="ghost" onClick={() => setCircle(voting ? 'talk' : 'vote')}>
                  {voting ? '声で話す' : '投票に戻る'}
                </Button>
              )}
            </div>
          )}
        </div>

        <section aria-label="記録" class={s['realLog']} tabIndex={0}>
          {v.lines.length === 0 ? <p class={s['muted']}>まだ記録はありません。</p> : null}
          <ChatLog
            label="発言のログ"
            items={v.lines.slice(-6).map((l) => ({
              id: l.id,
              speaker: l.name,
              text: l.tags.length ? `${l.text}［${l.tags.join('・')}］` : l.text,
            }))}
          />
        </section>

        <section aria-label="操作" class={s['controls']}>
          {screen.light ? (
            <p class={s['muted']}>軽量モード（手入力だけ）。設定の画面で戻せます。</p>
          ) : screen.speech.kind === 'failed' ? (
            <p class={s['muted']}>音声入力は使えません（{screen.speech.error}）。手入力で記録できます。</p>
          ) : (
            screen.voice && (
              <SpeechSetup state={screen.speech} onPrepare={() => run(() => play.prepareVoice())} />
            )
          )}
          {/* 声が使えないときは、手入力をすぐ押せる所に並べる（使えるときは「手で記録」から） */}
          {voiceOff && manualButtons}
          <Link href={`/game/${gid}/review`} class={s['endLink']}>
            ゲームを終える（役職を入れて振り返る）
          </Link>
        </section>

        <div class={`${g['dock']} ${g['dockSticky']}`}>
          <div class={voiceOff ? g['stack'] : g['advance']}>
            {!voiceOff && (
              <Button aria-haspopup="dialog" onClick={() => setSheet('manual')}>
                <Icon name="pen" size={20} /> 手で記録
              </Button>
            )}
            <Button variant="primary" onClick={() => run(() => play.advance())}>
              {screen.advanceLabel}
            </Button>
          </div>
        </div>
      </div>
      {manual === 'vote' && (
        <VoteSheet
          screen={screen}
          onClose={() => setManual(undefined)}
          onSubmit={(m) => run(() => play.manual(m))}
        />
      )}
      <ManualSheet
        key={manual ?? 'none'}
        kind={manual === 'vote' ? undefined : manual}
        screen={screen}
        onClose={() => setManual(undefined)}
        onSubmit={(m) => {
          setManual(undefined);
          run(() => play.manual(m));
        }}
      />
      <Sheet open={sheet === 'manual'} title="手で記録する" onClose={() => setSheet(undefined)}>
        {manualButtons}
      </Sheet>
      <Sheet open={sheet === 'settings'} title="この画面の設定" onClose={() => setSheet(undefined)}>
        <div class={g['stack']}>
          {canVoice && (
            <label class={s['toggle']}>
              <input
                type="checkbox"
                checked={screen.voice}
                onChange={(e) => run(() => play.setVoice(e.currentTarget.checked))}
              />
              音声入力
            </label>
          )}
          {screen.rotationState !== 'unsupported' && (
            <label class={s['toggle']}>
              <input
                type="checkbox"
                checked={screen.rotationState === 'on'}
                onChange={(e) => run(() => play.setRotate(e.currentTarget.checked))}
              />
              方位で座席を回す（平らに置いたとき）
            </label>
          )}
          {screen.rotationState === 'denied' && (
            <p class={s['muted']}>方位の利用が許可されていないため、座席は回しません。</p>
          )}
          <label class={s['toggle']}>
            <input
              type="checkbox"
              checked={screen.dim}
              onChange={(e) => run(() => play.setDim(e.currentTarget.checked))}
            />
            最低輝度（通知のほかを暗くする）
          </label>
          <Button onClick={() => setSheet(undefined)}>閉じる</Button>
        </div>
      </Sheet>
    </GameFrame>
  );
}

/**
 * 投票の記録（UX-16。ADR 0027）。投票先を先に選び、その人に投票した人をまとめて選ぶ。
 * 記録しても閉じず、続けて次の投票先の票を入れられる。入れ直した人の票は、後のものになる。
 */
function VoteSheet({
  screen,
  onClose,
  onSubmit,
}: {
  readonly screen: RealScreen;
  readonly onClose: () => void;
  readonly onSubmit: (m: ManualInput) => void;
}) {
  const alive = screen.players.filter((p) => p.alive);
  const [target, setTarget] = useState('');
  const [picked, setPicked] = useState<readonly string[]>([]);
  const by = picked.filter((id) => id !== target);
  const ready = target !== '' && by.length > 0;
  const nameOf = (id: string) => screen.players.find((p) => p.id === id)?.name ?? id;
  const voted = new Map(screen.view.votes.map((v) => [v.by, v.target]));
  return (
    <Sheet
      open
      title={`${MANUAL_LABEL.vote}を記録する`}
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose}>閉じる</Button>
          <Button
            variant="primary"
            disabled={!ready}
            onClick={() => {
              if (!ready) return;
              onSubmit({ kind: 'vote', by, target });
              setTarget('');
              setPicked([]);
            }}
          >
            記録する
          </Button>
        </>
      }
    >
      <label class={s['field']}>
        投票先
        <select value={target} onChange={(e) => setTarget(e.currentTarget.value)}>
          <option value="">選んでください</option>
          {alive.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <fieldset class={s['voters']}>
        <legend>投票した人（何人でも選べます）</legend>
        <div class={s['voterGrid']}>
          {alive.map((p) => {
            const to = voted.get(p.id);
            return (
              <button
                key={p.id}
                type="button"
                class={s['voter']}
                aria-pressed={by.includes(p.id)}
                disabled={p.id === target}
                onClick={() => setPicked(by.includes(p.id) ? by.filter((id) => id !== p.id) : [...by, p.id])}
              >
                <span>{p.name}</span>
                {to !== undefined && <small>→ {nameOf(to)}</small>}
              </button>
            );
          })}
        </div>
      </fieldset>
      <p role="status" class={s['muted']}>
        きょうの票: {alive.filter((p) => voted.has(p.id)).length}/{alive.length}人を記録しました
      </p>
    </Sheet>
  );
}

function ManualSheet({
  kind,
  screen,
  onClose,
  onSubmit,
}: {
  readonly kind: Exclude<Manual, 'vote'> | undefined;
  readonly screen: RealScreen;
  readonly onClose: () => void;
  readonly onSubmit: (m: ManualInput) => void;
}) {
  const alive = screen.players.filter((p) => p.alive);
  const [by, setBy] = useState('');
  const [target, setTarget] = useState('');
  const [role, setRole] = useState<string>('seer');
  const [result, setResult] = useState<'white' | 'black'>('white');
  if (!kind) return null;
  const needsBy = kind !== 'execute' && kind !== 'attack';
  const needsTarget = kind !== 'co';
  const ready = (!needsBy || by) && (!needsTarget || target) && (!needsBy || !needsTarget || by !== target);
  const submit = () => {
    if (!ready) return;
    if (kind === 'co') onSubmit({ kind, by, role: role as (typeof REAL_ROLES)[number] });
    else if (kind === 'divine' || kind === 'medium') onSubmit({ kind, by, target, result });
    else onSubmit({ kind, target });
  };
  const who = (label: string, value: string, set: (v: string) => void, list = alive) => (
    <label class={s['field']}>
      {label}
      <select value={value} onChange={(e) => set(e.currentTarget.value)}>
        <option value="">選んでください</option>
        {list.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <Sheet
      open
      title={`${MANUAL_LABEL[kind]}を記録する`}
      onClose={onClose}
      actions={
        <Button variant="primary" disabled={!ready} onClick={submit}>
          記録する
        </Button>
      }
    >
      {needsBy && who(kind === 'co' ? 'CO した人' : '結果を出した人', by, setBy)}
      {kind === 'co' && (
        <label class={s['field']}>
          役職
          <select value={role} onChange={(e) => setRole(e.currentTarget.value)}>
            {REAL_ROLES.filter((r) => r !== 'villager').map((r) => (
              <option key={r} value={r}>
                {roleLabel(r)}
              </option>
            ))}
          </select>
        </label>
      )}
      {needsTarget &&
        who(
          kind === 'execute' ? '処刑された人' : kind === 'attack' ? '襲撃された人' : '対象',
          target,
          setTarget,
        )}
      {(kind === 'divine' || kind === 'medium') && (
        <fieldset class={s['fieldset']}>
          <legend>結果</legend>
          <label>
            <input
              type="radio"
              name="result"
              checked={result === 'white'}
              onChange={() => setResult('white')}
            />
            白
          </label>
          <label>
            <input
              type="radio"
              name="result"
              checked={result === 'black'}
              onChange={() => setResult('black')}
            />
            黒
          </label>
        </fieldset>
      )}
    </Sheet>
  );
}
