import { computed, effect, signal, type ReadonlySignal, type Signal } from '@preact/signals';
import type { ScriptedUtterance } from '@domain/ports/fakes';
import { formatFinding } from '@domain/inference/contradictions';
import type { Color, Fact, PlayerId, Role } from '@domain/types';
import { getSetting, putSetting } from '@storage/schema';
import { adviseNow, ADVICE_TYPE_LABELS, type ShownAdvice } from '../advice/advise';
import { appContent, contentOf } from '../content/store';
import {
  DIM_KEY,
  LEVEL_KEY,
  LIGHT_KEY,
  lowBattery,
  saveLight,
  SPEECH_MODE_KEY,
  SPEECH_MODEL_KEY,
  VOICE_KEY,
  type UserLevel,
} from '../settings';
import { appDb } from '../shell';
import { seatMarks, type SeatMarkMap } from './marks';
import { openReal, type OpenedReal } from './open';
import { seatModels, type SeatModel } from './seatmap';
import { REAL_PHASE_LABELS, type RealView } from './session';
import type { SpeechState } from './speech';
import { keepAwake } from './wakelock';
import { calledName } from '../shared/names';
import { createSpeaker, loadTts, type Speaker } from '../shared/tts';
import { orientationRotation, type RotationState } from './orientation';

/**
 * リアルのプレイ画面のモデル（REAL-06。仕様 2.1・2.3・8・8.1、F-06・F-07・F-09・F-11）。
 * 通知は矛盾（オレンジ）を先に、アドバイス（ライトブルー）を後に、同時に3件まで。
 * あなたの役職名は出さず、席に★を付ける。
 */
export const MAX_NOTIFICATIONS = 3;

export interface RealNotification {
  readonly id: string;
  readonly kind: 'contradiction' | 'advice';
  readonly text: string;
  readonly tag?: string;
}

export interface RealSeatPlayer {
  readonly id: string;
  readonly name: string;
  readonly alive: boolean;
  readonly you?: boolean;
  readonly mark?: string;
}

export interface RealScreen {
  readonly view: RealView;
  readonly title: string;
  readonly phaseLabel: string;
  readonly mode: 'assist' | 'recorder';
  readonly seats: readonly SeatModel[];
  readonly players: readonly RealSeatPlayer[];
  /** 円の席に付ける印（名乗り・白黒・死因。UX-20）。 */
  readonly marks: SeatMarkMap;
  readonly tableShape: OpenedReal['tableShape'];
  readonly notifications: readonly RealNotification[];
  readonly speech: SpeechState;
  readonly voice: boolean;
  /** 最低輝度モード（UX-04）。 */
  readonly dim: boolean;
  /** 方位での回転（度。UX-03）と、その状態。 */
  readonly rotation: number;
  readonly rotationState: RotationState;
  /** 電池の軽量モード（手入力だけ。UX-06）。 */
  readonly light: boolean;
  /** 電池が少ないので軽量モードを勧める。 */
  readonly suggestLight: boolean;
  readonly noticeText?: string;
  /** 次へ進む操作の名前。 */
  readonly advanceLabel: string;
}

/** 手入力（F-06）。 */
export type ManualInput =
  | { readonly kind: 'co'; readonly by: string; readonly role: Role }
  | {
      readonly kind: 'divine' | 'medium';
      readonly by: string;
      readonly target: string;
      readonly result: Color;
    }
  /** 同じ人に投票した人を、まとめて入れられる（UX-16）。 */
  | { readonly kind: 'vote'; readonly by: readonly string[]; readonly target: string }
  | { readonly kind: 'execute' | 'attack'; readonly target: string };

export interface RealPlay {
  readonly screen: ReadonlySignal<RealScreen>;
  press(speaker: string | null): void;
  setSpeaker(speaker: string | null): void;
  release(): void;
  assign(seat: string): void;
  reassign(utteranceId: string, seat: string): void;
  confirm(factId: string, yes: boolean): Promise<void>;
  undo(factId: string): Promise<void>;
  manual(input: ManualInput): Promise<void>;
  /** きょうの票を直す。投票先を渡さなければ、その人の票を消す（UX-19）。 */
  correctVote(by: string, target?: string): Promise<void>;
  advance(): Promise<void>;
  /** 夜から次の日の朝へ。襲撃された人がいれば、朝の出来事として記録する（UX-20）。 */
  dawn(victim?: string): Promise<void>;
  setVoice(on: boolean): Promise<void>;
  /** 「音声入力を始める」（モデルを取って読み込む。REAL-11）。 */
  prepareVoice(): Promise<void>;
  setDim(on: boolean): Promise<void>;
  /** 方位で回す（iPhone は初めに許可を求める。ボタンの操作の中で呼ぶ）。 */
  setRotate(on: boolean): Promise<void>;
  /** 中央ボタンを押している間は回転を止める。 */
  hold(on: boolean): void;
  /** 軽量モードを勧められて断った。 */
  dismissLight(): void;
  /** プレイ画面を出している間だけ true（画面の点灯を保つ）。 */
  setOnScreen(on: boolean): void;
  close(): void;
}

export type RealOpen = { readonly kind: 'ready'; readonly play: RealPlay } | { readonly kind: 'missing' };

let cache: { id: string; p: Promise<RealOpen> } | undefined;

/** 同じ id は1回だけ開く（画面の作り直しで Worker を作り直さない）。 */
export function openRealPlay(id: string): Promise<RealOpen> {
  if (cache?.id !== id) {
    cache?.p.then(
      (r) => r.kind === 'ready' && r.play.close(),
      () => undefined,
    );
    cache = { id, p: create(id) };
  }
  return cache.p;
}

/** 軽量モードにして、音声入力なしで開き直す（UX-06）。 */
export async function switchToLight(id: string): Promise<RealOpen> {
  await saveLight(true);
  closeRealPlay();
  return openRealPlay(id);
}

export function closeRealPlay(): void {
  cache?.p.then(
    (r) => r.kind === 'ready' && r.play.close(),
    () => undefined,
  );
  cache = undefined;
}

async function create(id: string): Promise<RealOpen> {
  const db = await appDb();
  // 画面テストのビルド（--mode e2e）だけ、音声認識の台本を決められる
  const script =
    import.meta.env.MODE === 'e2e'
      ? await getSetting<ScriptedUtterance[] | undefined>(db, 'e2eSpeechScript', undefined)
      : undefined;
  const light = await getSetting<boolean>(db, LIGHT_KEY, false);
  const opened = await openReal(id, { ...(script ? { script } : {}), light });
  if (!opened) return { kind: 'missing' };
  const boot = await appContent();
  const rules = contentOf(boot, 'rules');
  const level = await getSetting<UserLevel>(db, LEVEL_KEY, 'beginner');
  const voice = signal(await getSetting<boolean>(db, VOICE_KEY, true));
  const dim = signal(await getSetting<boolean>(db, DIM_KEY, false));
  const suggestLight = signal(!light && (await lowBattery()));
  const tts = await loadTts();
  return {
    kind: 'ready',
    play: createPlay(id, opened, {
      rules,
      advices: contentOf(boot, 'advices'),
      level,
      voice,
      dim,
      light,
      suggestLight,
      ...(tts.real ? { speaker: createSpeaker(tts.voice) } : {}),
    }),
  };
}

function createPlay(
  id: string,
  opened: OpenedReal,
  opts: {
    rules: Parameters<typeof adviseNow>[0]['rules'];
    advices: Parameters<typeof adviseNow>[0]['advices'];
    level: UserLevel;
    voice: Signal<boolean>;
    dim: Signal<boolean>;
    light: boolean;
    suggestLight: Signal<boolean>;
    /** 読み上げ（UX-01。矛盾とアドバイスの先頭1件、同じ内容は1日1回）。 */
    speaker?: Speaker;
  },
): RealPlay {
  const { session } = opened;
  /** 通知の文の中での呼び方（番号の席は「3番」）。 */
  const called = Object.fromEntries(opened.players.map((p) => [p.id, calledName(p.name)]));
  const nameOf = (p: PlayerId) => called[p] ?? String(p);
  const seats = seatModels(
    opened.players.map((p) => p.id),
    opened.tableShape,
  );

  // 音声認識の方式を設定画面に出すため覚えておく
  const stopMode = effect(() => {
    const s = opened.speech.state.value;
    if (s.kind !== 'ready') return;
    void appDb().then(async (d) => {
      await putSetting(d, SPEECH_MODE_KEY, s.info.mode);
      await putSetting(d, SPEECH_MODEL_KEY, s.info.modelVersion);
    });
  });

  // 方位での回転（UX-03）
  const orient = orientationRotation();

  // 聞き取り中（音声入力がオンで、使える間）は画面を点けたまま保つ（REAL-10）
  const onScreen = signal(false);
  const listening = computed(
    () =>
      onScreen.value &&
      opts.voice.value &&
      !opts.light &&
      !['failed', 'setup'].includes(opened.speech.state.value.kind),
  );
  const stopAwake = keepAwake(listening);
  // 使える間はマイクを開いておき、使っていない間（オフにした・盤面などへ移った）は閉じる
  const stopMic = effect(() => {
    const ready = opened.speech.state.value.kind === 'ready';
    if (!listening.value) opened.speech.rest();
    else if (ready) opened.speech.wake();
  });

  // 矛盾は前回から増えたものだけを通知にする
  const contradictions = signal<RealNotification[]>([]);
  const stopFindings = effect(() => {
    const ch = session.view.value.changes;
    if (!ch || ch.addedFindings.length === 0) return;
    const added = ch.addedFindings.map((f, i) => ({
      id: `c:${ch.logLength}:${i}`,
      kind: 'contradiction' as const,
      text: formatFinding(f, opts.rules.contradictions[f.id]?.message ?? f.id, nameOf),
    }));
    // 同じ文の矛盾（同じ役職の名乗りが2人いるときの、それぞれの人の分など）は1つにまとめる（UX-20）
    contradictions.value = [...added, ...contradictions.peek()]
      .filter((n, i, all) => all.findIndex((m) => m.text === n.text) === i)
      .slice(0, MAX_NOTIFICATIONS);
  });
  const removeGone = effect(() => {
    const ch = session.view.value.changes;
    if (!ch || ch.removedFindings.length === 0) return;
    contradictions.value = [];
  });

  // 発言アドバイス（支援モードで、あなたが生きていて議論の間。F-11）
  const advices = signal<ShownAdvice[]>([]);
  const shown: { adviceId: string; at: number }[] = [];
  let adviceKey = '';
  const stopAdvice = effect(() => {
    const v = session.view.value;
    const you = opened.you;
    // 投票の間は、議論の終わりのアドバイスを読み返せるように残す（UX-20）
    if (v.phase === 'vote' && adviceKey !== '') return;
    const canTalk =
      opened.mode === 'assist' && you !== undefined && v.phase === 'day' && !v.dead.includes(you);
    const key = canTalk ? `${v.day}:${v.lines.length}:${v.pending.length}` : '';
    if (key === adviceKey) return;
    adviceKey = key;
    if (!canTalk) {
      advices.value = [];
      return;
    }
    void opened.log().then((log) => {
      if (adviceKey !== key) return;
      const now = Date.now();
      const picked = adviseNow({
        players: opened.players.map((p) => p.id as PlayerId),
        names: called,
        you: you as PlayerId,
        day: v.day,
        phase: 'day',
        log,
        regulation: opened.regulation,
        knowledge: opened.knowledge,
        rules: opts.rules,
        advices: opts.advices,
        level: opts.level,
        now,
        seed: hash(id) + v.day * 100 + v.lines.length,
        shown,
      });
      for (const a of picked) shown.push({ adviceId: a.id, at: now });
      advices.value = picked;
    });
  });

  // 席の印（UX-20）: 記録・確定・取り消しのたびに、brain の事実から作り直す
  const marks = signal<SeatMarkMap>({});
  let markKey: readonly unknown[] = [];
  const stopMarks = effect(() => {
    const { lines, pending, undoable, dead } = session.view.value;
    const key = [lines, pending, undoable, dead];
    if (key.every((k, i) => k === markKey[i])) return;
    markKey = key;
    void opened.log().then((log) => {
      if (markKey === key)
        marks.value = seatMarks(
          opened.players.map((p) => p.id as PlayerId),
          log,
        );
    });
  });

  const screen = computed((): RealScreen => {
    const v = session.view.value;
    const notice = v.notice;
    const notifications = [
      ...contradictions.value,
      ...advices.value.map((a) => ({
        id: `a:${a.id}`,
        kind: 'advice' as const,
        text: a.text,
        tag: ADVICE_TYPE_LABELS[a.type],
      })),
    ].slice(0, MAX_NOTIFICATIONS);
    return {
      view: v,
      title: `${v.day}日目・${REAL_PHASE_LABELS[v.phase]}`,
      phaseLabel: REAL_PHASE_LABELS[v.phase],
      mode: opened.mode,
      seats,
      players: opened.players.map((p) => ({
        id: p.id,
        name: p.name,
        alive: !v.dead.includes(p.id),
        ...(p.id === opened.you ? { you: true, mark: '★' } : {}),
      })),
      marks: marks.value,
      tableShape: opened.tableShape,
      notifications,
      speech: opened.speech.state.value,
      voice: opts.voice.value,
      dim: opts.dim.value,
      rotation: orient.rotation.value,
      rotationState: orient.state.value,
      light: opts.light,
      suggestLight: opts.suggestLight.value,
      ...(notice
        ? {
            noticeText:
              notice.kind === 'mishear'
                ? notice.guide
                  ? '聞き取れませんでした。続くときは手入力（CO・結果・投票）を使ってください'
                  : '聞き取れませんでした'
                : `音声入力を使えません（${notice.error}）。手入力（CO・結果・投票）で記録できます`,
          }
        : {}),
      advanceLabel: v.phase === 'day' ? '投票へ' : v.phase === 'vote' ? '夜へ' : `${v.day + 1}日目の朝へ`,
    };
  });

  // 読み上げ: 通知の先頭1件を、同じ内容は1日に1回（話している間は待つ。マイクが拾うため）
  const stopSpeak = effect(() => {
    const sc = screen.value;
    const head = sc.notifications[0];
    if (opts.speaker && head && !sc.view.recording) opts.speaker.speakOnce(sc.view.day, head.text);
  });

  const toFacts = (m: ManualInput): Fact[] => {
    const day = session.view.value.day;
    switch (m.kind) {
      case 'co':
        return [{ kind: 'co', day, by: m.by as PlayerId, role: m.role }];
      case 'divine':
      case 'medium':
        return [{ kind: m.kind, day, by: m.by as PlayerId, target: m.target as PlayerId, result: m.result }];
      case 'vote':
        return m.by.map((by) => ({
          kind: 'vote',
          day,
          by: by as PlayerId,
          target: m.target as PlayerId,
          runoff: false,
        }));
      case 'execute':
      case 'attack':
        return [{ kind: m.kind, day, target: m.target as PlayerId }];
    }
  };

  return {
    screen,
    press(sp) {
      opts.speaker?.stop();
      void session.press(sp);
    },
    setSpeaker: (sp) => session.setSpeaker(sp),
    release: () => void session.release(),
    assign: (seat) => void session.assign(seat),
    reassign: (u, seat) => void session.reassign(u, seat),
    confirm: (f, yes) => session.confirm(f, yes),
    undo: (f) => session.undo(f),
    manual: (m) => session.manual(toFacts(m)),
    correctVote: (by, target) => session.correctVote(by, target),
    advance: () => session.advance(),
    async dawn(victim) {
      await session.advance();
      // 襲撃の事実の日は、犠牲者が分かった朝の日にする（board の isPeacefulMorning と同じ）
      if (victim)
        await session.manual([{ kind: 'attack', day: session.view.value.day, target: victim as PlayerId }]);
    },
    setOnScreen(on) {
      onScreen.value = on;
    },
    async setRotate(on) {
      if (on) await orient.enable();
      else orient.disable();
    },
    hold(on) {
      orient.hold(on);
    },
    dismissLight() {
      opts.suggestLight.value = false;
    },
    async setDim(on) {
      opts.dim.value = on;
      await putSetting(await appDb(), DIM_KEY, on);
    },
    async setVoice(on) {
      opts.voice.value = on;
      await putSetting(await appDb(), VOICE_KEY, on);
    },
    prepareVoice: () => opened.speech.prepare(),
    close() {
      stopMode();
      stopMic();
      stopFindings();
      removeGone();
      stopAdvice();
      stopMarks();
      stopAwake();
      stopSpeak();
      opts.speaker?.stop();
      orient.dispose();
      opened.close();
    },
  };
}

function hash(s: string): number {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 100000;
}
