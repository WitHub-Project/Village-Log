import { computed, effect, signal, type ReadonlySignal } from '@preact/signals';
import type { CpuProfile } from '@domain/cpu';
import { ENGINE_VERSION, type Awaiting, type SaidFact } from '@domain/gm/engine';
import { questionTopicOf } from '@domain/cpu/topic';
import {
  ROLE_LABELS,
  ROLES,
  type Fact,
  type FactId,
  type GameId,
  type PlayerId,
  type PrivateResult,
  type Role,
} from '@domain/types';
import { createWorkerClient, type WorkerClient } from '@workers/client';
import type { BrainApi } from '@workers/brain.worker';
import type { CpuApi } from '@workers/cpu.worker';
import { createSecretVault } from '@storage/secret-vault';
import { getSetting, type VillageLogDb } from '@storage/schema';
import { adviseNow, type ShownAdvice } from '../advice/advise';
import { appContent, contentOf } from '../content/store';
import { APP_VERSION, LEVEL_KEY, LIGHT_KEY, VOICE_KEY, WITCORE_VERSION, type UserLevel } from '../settings';
import { seatModels, type SeatModel } from '../real/seatmap';
import { MISHEAR_BELOW } from '../real/session';
import { CHARACTER_VOICES } from '@domain/voice/cast';
import {
  castReader,
  deviceReader,
  HAS_CAST_VOICES,
  type LineReader,
  type ReaderState,
} from '../shared/line-reader';
import { createSpeaker, loadTts } from '../shared/tts';
import { openSpeech, type SpeechInput, type SpeechState } from '../real/speech';
import type { ScriptedUtterance } from '@domain/ports/fakes';
import { appDb } from '../shell';
import { soloSetupKey } from './pending';
import { profileOf } from './setup';
import { summarize, type Claim, type MorningNews } from './summary';
import { afterYou, beforeVote, LINE_INTERVAL_MS, pauseAfter } from './pace';
import { SoloSession, type CpuPort, type NewSoloGame, type SoloView } from './session';
import type { PendingSoloGame } from './setup';

/**
 * ソロの対戦の画面が使うもの（UI-05。仕様 6.3）。SoloSession に Worker・保存・配信データをつなぎ、
 * 画面には「何をするか」の関数（CO・結果報告・疑う・質問・投票先の宣言・自由入力）と、表示用の状態だけを渡す。
 * - 練習モードの推理は、あなたの知識と公開の事実だけから brain Worker で出す（秘匿状態は使わない）
 * - あなたの発言の文は定型（ボタンの文言）か、入力した文そのまま
 */
export interface SoloPlayer {
  readonly id: string;
  readonly name: string;
  readonly alive: boolean;
  readonly you: boolean;
  readonly personality?: 'calm' | 'bold' | 'careful' | 'chatty';
  readonly portrait?: string;
}

export interface ChatLine {
  readonly id: string;
  readonly speaker: string;
  readonly name: string;
  readonly text: string;
  readonly you: boolean;
  /** だれに言ったか（「〇〇さん」か「あなた」。みんなに向けた発言ならなし）。 */
  readonly to?: string;
  readonly day: number;
  readonly personality?: SoloPlayer['personality'];
}

export interface PendingConfirm {
  readonly id: string;
  /** 「これは〇〇ですか？」の〇〇。 */
  readonly label: string;
}

export interface RoleCount {
  readonly role: Role;
  readonly label: string;
  readonly count: number;
}

export interface SoloScreen {
  readonly gameId: string;
  /** この村の役職の人数（役職の順。0人の役職は除く）と全員の人数。 */
  readonly roleCounts: readonly RoleCount[];
  readonly playerCount: number;
  /** あなたの直前の発言を訂正できる（そのあと誰もまだ話していない）。 */
  readonly canCorrect: boolean;
  /** 投票の画面から議論へ戻れる（決選でなく、まだ誰も投票していない。UX-12）。 */
  readonly canBackToTalk: boolean;
  readonly day: number;
  readonly phase: string;
  readonly round: number;
  readonly rounds: number;
  readonly mode: 'battle' | 'practice';
  readonly yourRole: Role;
  readonly yourRoleLabel: string;
  readonly youAlive: boolean;
  readonly players: readonly SoloPlayer[];
  readonly awaiting: Awaiting;
  readonly busy: boolean;
  /** 議論が自動で進んでいるか（「みんなの話を聞く」で進み、「話を止める」で止まる）。 */
  readonly flowing: boolean;
  /** 話を進められなかった・時間がかかりすぎている（UX-31）。 */
  readonly stuck: boolean;
  /** 議論の発言がすべて終わり、次は投票。 */
  readonly talkOver: boolean;
  readonly chat: readonly ChatLine[];
  /** まだ言っていないあなたの占い・霊能の結果。 */
  readonly unreported: readonly { readonly target: string; readonly result: 'white' | 'black' }[];
  /** 人狼のときの仲間。 */
  readonly mates: readonly string[];
  /** いちばん新しい投票の発表（全員の投票先と票数、処刑された人）。 */
  readonly lastVote?: VoteAnnouncement;
  /** いま名乗っている人と、その人が言った結果（UX-11）。 */
  readonly claims: readonly Claim[];
  /** 今朝の知らせ（昨夜襲われた人と、前の日に処刑された人。UX-11）。 */
  readonly morning: MorningNews;
  /** あなたが人狼で襲撃先を選ぶときの、仲間の希望。 */
  readonly wishes: readonly { readonly mate: string; readonly target: string }[];
  /** 練習モードの発言アドバイス（3件まで。ADV-08）。 */
  readonly advices: readonly ShownAdvice[];
  /** 声で話す（UX-02）。音声入力がオフか軽量モードなら undefined。 */
  readonly voice?: {
    readonly seats: readonly SeatModel[];
    readonly recording: boolean;
    /** 指を離したあと、話した言葉を文字にしている。 */
    readonly hearing: boolean;
    readonly target: string | null;
    readonly ready: boolean;
    readonly speech: SpeechState;
    readonly notice?: string;
  };
  /** CPU の声の用意（UX-25）。読み上げを使わないときと、声のモデルを配っていないビルドでは undefined。 */
  readonly reader?: ReaderState;
  /** 練習モードの推理（表示用の人狼度）。 */
  readonly wolf?: Readonly<Record<string, number>>;
  readonly pending: readonly PendingConfirm[];
  readonly winner?: 'village' | 'wolf';
  readonly revealedRoles?: Readonly<Record<string, Role>>;
}

export interface VoteAnnouncement {
  readonly day: number;
  readonly runoff: boolean;
  readonly ballots: readonly { readonly by: string; readonly target: string }[];
  /** 票数の多い順。 */
  readonly tally: readonly { readonly name: string; readonly count: number }[];
  readonly executed?: string;
}

export interface SoloPlay {
  readonly screen: ReadonlySignal<SoloScreen>;
  co(role: Role): Promise<void>;
  report(): Promise<void>;
  suspect(target: string): Promise<void>;
  /** 質問する（target は相手の id か、みんな＝ASK_ALL）。text は書いた質問（空なら定型の問い）。 */
  question(target: string, text?: string): Promise<void>;
  /** 直前の発言を取り消す。自由入力・声の発言なら、その文を返す（書き直せるように）。 */
  correct(): Promise<string | undefined>;
  declareVote(target: string): Promise<void>;
  sayText(text: string, swipeTarget?: string): Promise<void>;
  /** 声で話す（UX-02）: 押す・スワイプの席（null は全員）・離す。 */
  /** 「音声入力を始める」（モデルを取って読み込む。REAL-11）。 */
  voicePrepare(): Promise<void>;
  /** 声で話す欄を出している（マイクを開いておく）。 */
  voiceWake(): void;
  /** 声で話す欄を閉じた・画面を離れた（マイクを閉じ、録音の途中ならやめる）。 */
  voiceRest(): void;
  voicePress(): void;
  voiceTarget(target: string | null): void;
  voiceRelease(): Promise<void>;
  confirm(id: string, yes: boolean): Promise<void>;
  /** 議論を自動で進める・止める。 */
  setFlowing(on: boolean): void;
  /** 画面の都合で待ってもらう（入力の途中・シートを開いている間・画面を離れた間）。 */
  hold(on: boolean): void;
  toVote(): Promise<void>;
  /** 投票の画面から議論へ戻る（押し間違えた「投票へ」の取り消し。UX-12）。 */
  backToTalk(): Promise<void>;
  vote(target: string): Promise<void>;
  night(target: string): Promise<void>;
  close(): void;
}

export type OpenResult =
  | { readonly kind: 'ready'; readonly play: SoloPlay }
  | { readonly kind: 'missing' }
  | { readonly kind: 'ended' }
  | { readonly kind: 'cannotResume' };

const COLOR = { white: '白', black: '黒' } as const;
/** 「みんな」への質問。 */
export const ASK_ALL = 'all';
/** 質問の文を書かなかったときの問い。 */
export const DEFAULT_QUESTION = 'いまどう考えていますか？';
const RELATION_LABEL = {
  suspect: '疑い',
  question: '質問',
  defend: '庇い',
  agree: '同意',
  object: '反論',
  answer: '回答',
} as const;

/** 読み上げが終わるのを待つ上限（終わりを知らせない端末がある）。 */
const SPEAKING_LIMIT_MS = 15_000;
/** 話した言葉が文字になるのを、みんなが待つ上限。過ぎたら話を進め、発言は文字になったときに足す（UX-31）。 */
const HEARING_LIMIT_MS = 8_000;
const voiceFailed = (e: unknown) =>
  `音声入力を使えません（${e instanceof Error ? e.message : String(e)}）。文字で入力してください`;
/** 次の発言がこれだけ出なければ、止まっているかもしれないと知らせる（UX-31）。 */
const STUCK_MS = 10_000;

const opening = new Map<string, Promise<OpenResult>>();

/** 対戦の画面を開く（始める前なら作り、進行中なら再開する）。同じゲームは1つだけ。 */
export function openSoloPlay(id: string): Promise<OpenResult> {
  let p = opening.get(id);
  if (!p) {
    p = openNow(id);
    opening.set(id, p);
    p.then(
      (r) => r.kind !== 'ready' && opening.delete(id),
      () => opening.delete(id),
    );
  }
  return p;
}

/** 閉じる（テストと、ゲームが終わったあと）。 */
export async function closeSoloPlay(id: string): Promise<void> {
  const p = opening.get(id);
  opening.delete(id);
  const r = await p?.catch(() => undefined);
  if (r?.kind === 'ready') r.play.close();
}

async function openNow(id: string): Promise<OpenResult> {
  const db = await appDb();
  const gid = id as GameId;
  const [setup, record, saved] = await Promise.all([
    getSetting<PendingSoloGame | undefined>(db, soloSetupKey(id), undefined),
    db.games.get(gid),
    db.players.where('gameId').equals(gid).toArray(),
  ]);
  if (record?.status === 'ended') return { kind: 'ended' };
  if (!setup) return { kind: 'missing' };

  const boot = await appContent();
  const characters = contentOf(boot, 'characters').characters;
  const personalities = contentOf(boot, 'personalities').personalities;
  const rules = contentOf(boot, 'rules');
  const chars = setup.characters.map((c) => characters.find((x) => x.id === c));
  if (chars.some((c) => !c)) return { kind: 'missing' };
  const roster = [setup.nickname ?? 'あなた', ...chars.map((c) => c!.name)];
  const players = roster.map((_, i) => `p${i + 1}` as PlayerId);
  // 途中の対局は、始めたときの名前のまま続ける（あとで CPU の名前を変えても、前の発言と食い違わない。UX-32）
  const names = roster.map((name, i) => saved.find((p) => p.id === players[i])?.name ?? name);
  const profiles: Record<PlayerId, CpuProfile> = {};
  chars.forEach((c, i) => {
    profiles[players[i + 1]!] = profileOf(c!, personalities);
  });
  const game: NewSoloGame = {
    id: gid,
    regulation: setup.regulation,
    difficulty: setup.difficulty,
    names,
    seed: setup.seed,
    rounds: setup.rounds,
    mode: setup.mode,
    ...(setup.yourRole ? { yourRole: setup.yourRole } : {}),
    cpu: {
      profiles,
      sets: contentOf(boot, 'cpuLines').sets,
      view: { features: rules.features, hiddenRoleWeights: rules.hiddenRoleWeights },
    },
  };

  // 声で話す（UX-02）。音声入力がオンで軽量モードでなければ、speech Worker を立てる
  const voiceOn =
    (await getSetting<boolean>(db, VOICE_KEY, true)) && !(await getSetting<boolean>(db, LIGHT_KEY, false));
  const script =
    import.meta.env.MODE === 'e2e'
      ? await getSetting<ScriptedUtterance[] | undefined>(db, 'e2eSpeechScript', undefined)
      : undefined;
  const speech = voiceOn
    ? openSpeech({
        players: names.map((name, i) => ({ id: players[i]!, name })),
        ...(script ? { script } : {}),
      })
    : undefined;
  const tts = await loadTts();
  /** CPU のセリフの読み上げ（UX-01・UX-25）。声のモデルを配っていれば、キャラごとの声で読む。 */
  const openReader = (): LineReader => {
    const device = deviceReader(
      createSpeaker(tts.voice),
      Object.fromEntries(players.slice(1).map((p) => [p, profiles[p]!.params.voice])),
    );
    if (!HAS_CAST_VOICES) return device;
    const voices = Object.fromEntries(
      chars.flatMap((c, i) => {
        const v = CHARACTER_VOICES[c!.id];
        return v ? [[players[i + 1]!, v]] : [];
      }),
    );
    return castReader({ voices, fallback: device });
  };
  const cpuClient = createWorkerClient<CpuApi>(
    () => new Worker(new URL('../../workers/cpu.worker.ts', import.meta.url), { type: 'module' }),
  );
  const brainClient = createWorkerClient<BrainApi>(
    () => new Worker(new URL('../../workers/brain.worker.ts', import.meta.url), { type: 'module' }),
  );
  const cpu: CpuPort = {
    init: (s) => cpuClient.api.init(s),
    step: (d, c) => cpuClient.api.step(d, c),
    prefetch: (d) => cpuClient.api.prefetch(d),
    mateWishes: (d, c) => cpuClient.api.mateWishes(d, c),
    discard: () => cpuClient.api.discard(),
  };
  const deps = {
    db,
    vault: createSecretVault(db),
    cpu,
    versions: {
      app: APP_VERSION,
      engine: String(ENGINE_VERSION),
      content: JSON.stringify(boot.versions),
      aiCore: WITCORE_VERSION,
    },
    now: () => Date.now(),
    lineIntervalMs: setup.lineIntervalMs ?? LINE_INTERVAL_MS,
    understand: async (req: Parameters<BrainApi['understand']>[0]) =>
      (await brainClient.api.understand(req)).value,
  };
  const reader = tts.solo ? openReader() : undefined;
  const close = () => {
    speech?.close();
    reader?.close();
    cpuClient.terminate();
    brainClient.terminate();
  };
  try {
    const session = record ? await SoloSession.resume(deps, game) : await SoloSession.create(deps, game);
    if (!session) {
      close();
      return { kind: 'cannotResume' };
    }
    if (!record) await session.advance();
    const v = session.view.value;
    await brainClient.api.init({
      players,
      regulation: setup.regulation,
      knowledge: v.yourKnowledge,
      names: players.map((p, i) => ({ id: p, name: names[i]! })),
      dictionary: contentOf(boot, 'dictionaries').entries,
      weights: {
        features: rules.features,
        hiddenRoleWeights: rules.hiddenRoleWeights,
        lineWeights: rules.lineWeights,
        displayStep: rules.displayStep,
      },
      contradictions: rules.contradictions,
      log: v.log,
    });
    const history = await loadChat(db, gid, v);
    const level = await getSetting<UserLevel>(db, LEVEL_KEY, 'beginner');
    return {
      kind: 'ready',
      play: createPlay({
        db,
        session,
        setup,
        brain: brainClient,
        close,
        history,
        chars: chars.map((c) => c!),
        advice: { advices: contentOf(boot, 'advices'), rules, level },
        speech,
        reader,
      }),
    };
  } catch (e) {
    close();
    throw e;
  }
}

type Char = {
  readonly name: string;
  readonly personality: NonNullable<SoloPlayer['personality']>;
  readonly portrait: { readonly small: string };
};

async function loadChat(db: VillageLogDb, id: GameId, v: SoloView): Promise<ChatLine[]> {
  const rows = await db.utterances.where('gameId').equals(id).toArray();
  return rows
    .sort((a, b) => a.at - b.at)
    .map((u) => ({
      id: u.id,
      speaker: u.speaker ?? '',
      name: v.players.find((p) => p.id === u.speaker)?.name ?? '',
      text: u.text ?? '',
      you: u.speaker === v.you,
      ...addresseeOf(v, u.to),
      day: u.day,
    }));
}

const addresseeOf = (v: SoloView, to: string | undefined): { to?: string } =>
  to === undefined
    ? {}
    : { to: to === v.you ? 'あなた' : `${v.players.find((p) => p.id === to)?.name ?? ''}さん` };

/** 声で話す欄の様子。 */
interface VoiceUse {
  /** 押している間。 */
  readonly recording: boolean;
  /** 指を離したあと、文字になるまで。 */
  readonly hearing: boolean;
  readonly target: string | null;
  readonly notice?: string;
}
const VOICE_IDLE: VoiceUse = { recording: false, hearing: false, target: null };

function createPlay(opts: {
  db: VillageLogDb;
  session: SoloSession;
  setup: PendingSoloGame;
  brain: WorkerClient<BrainApi>;
  close: () => void;
  history: ChatLine[];
  chars: readonly Char[];
  advice: Pick<Parameters<typeof adviseNow>[0], 'advices' | 'rules' | 'level'>;
  speech?: SpeechInput | undefined;
  /** CPU のセリフの読み上げ（UX-01・UX-25）。 */
  reader?: LineReader | undefined;
}): SoloPlay {
  const { db, session, setup, brain } = opts;
  const view = session.view;
  const personalityOf = (p: string) => {
    const i = view.value.players.findIndex((x) => x.id === p);
    return i > 0 ? opts.chars[i - 1]?.personality : undefined;
  };
  const chat = signal<ChatLine[]>(
    opts.history.map((c) => ({ ...c, ...withPersonality(personalityOf(c.speaker)) })),
  );
  const wolf = signal<Readonly<Record<string, number>> | undefined>(undefined);
  const seats = seatModels(
    view.value.players.map((p) => p.id),
    'round',
  );
  const voice = signal<VoiceUse>(VOICE_IDLE);
  /** 声が文字になるのを、みんなが待っているか。 */
  const awaitingVoice = signal(false);
  let starting: Promise<boolean> = Promise.resolve(false);
  let startError: unknown;
  /** 押した回の番号。やめた回の結果は使わない。 */
  let press = 0;
  const pending = signal<(PendingConfirm & { fact: Fact; confidence: number })[]>([]);
  // 直前のあなたの発言（訂正で取り消す。誰かが話したり進めたりしたら消す）
  const lastMine = signal<
    { chatId: string; ids: readonly FactId[]; text: string; free: boolean } | undefined
  >(undefined);
  const wishes = signal<{ mate: string; target: string }[]>([]);
  let wishKey = '';
  const stopWishes = effect(() => {
    const v = view.value;
    const w = v.awaiting;
    const key = w.kind === 'night' && w.action === 'attack' ? `${v.day}` : '';
    if (key === wishKey) return;
    wishKey = key;
    wishes.value = [];
    if (!key) return;
    void session.mateWishes().then((r) => {
      if (wishKey !== key) return;
      const name = (p: string) => view.value.players.find((x) => x.id === p)?.name ?? p;
      wishes.value = Object.entries(r).map(([mate, target]) => ({ mate: name(mate), target: name(target) }));
    });
  });
  let seenCpu = view.value.utterances.length;
  let seenLog = view.value.log.length;
  let seenKnowledge = JSON.stringify(view.value.yourKnowledge);
  let mine = 0;
  let inferring = Promise.resolve();
  // 画面の操作は1つずつ（自由入力の分類中に議論が進んでも重ならないように）
  const acting = signal(false);
  let queue: Promise<unknown> = Promise.resolve();
  const act =
    <A extends unknown[]>(fn: (...args: A) => Promise<void>) =>
    (...args: A): Promise<void> => {
      const run = queue.then(async () => {
        acting.value = true;
        try {
          await fn(...args);
        } finally {
          acting.value = false;
        }
      });
      queue = run.catch(() => undefined);
      return run;
    };

  // ---- 議論の流れ（ADR 0025）。CPU は自分たちで話し続け、あなたはいつでも割り込める ----
  const base = setup.lineIntervalMs ?? LINE_INTERVAL_MS;
  /** 開いたときは止めておき、「みんなの話を聞く」で始まる（ADR 0029）。 */
  const flowing = signal(setup.autoTalk ?? false);
  /** 画面が出るまでは待つ。 */
  const held = signal(true);
  const visible = signal(document.visibilityState !== 'hidden');
  /** 自動で1つ進めている途中（ボタンは使えるままにする。押した操作はこのあとに並ぶ）。 */
  const stepping = signal(false);
  const stuck = signal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let nextAt = 0;
  let shownAt = 0;
  const pause = (ms: number) => {
    shownAt = Date.now();
    nextAt = shownAt + ms;
  };
  const talkOver = (v: SoloView) => v.awaiting.kind === 'talk' && v.round >= v.rounds;
  const canFlow = () =>
    flowing.value &&
    !held.value &&
    visible.value &&
    view.value.awaiting.kind === 'talk' &&
    !acting.value &&
    !voice.value.recording &&
    !awaitingVoice.value &&
    pending.value.length === 0;
  const step = () => {
    if (opts.reader?.speaking()) {
      if (Date.now() - shownAt < SPEAKING_LIMIT_MS) {
        timer = setTimeout(step, 250);
        return;
      }
      // 終わりを知らせないまま残ると、次のセリフが読まれない
      opts.reader.stop();
    }
    queue = queue.then(async () => {
      if (!canFlow()) return;
      const over = talkOver(view.value);
      stepping.value = true;
      const late = setTimeout(() => (stuck.value = true), STUCK_MS);
      try {
        lastMine.value = undefined;
        await session.nextLine();
        stuck.value = false;
        // 議論が終わったら、投票の前に話す時間を取る
        if (!over && talkOver(view.value)) pause(beforeVote(base));
      } catch (e) {
        // 黙って止めると、固まったように見える（UX-31）
        console.error('話を進められない', e);
        flowing.value = false;
        stuck.value = true;
      } finally {
        clearTimeout(late);
        stepping.value = false;
      }
    });
  };
  const stopFlow = effect(() => {
    clearTimeout(timer);
    if (canFlow() && !stepping.value) timer = setTimeout(step, Math.max(base * 0.3, nextAt - Date.now()));
  });
  /** 録音をやめる。指を離した知らせが来ないまま残ると、話がずっと進まない（UX-31）。 */
  const cancelVoice = () => {
    awaitingVoice.value = false;
    if (!voice.value.recording) return;
    press++;
    voice.value = VOICE_IDLE;
    void starting.then((ok) => (ok ? opts.speech?.stop() : undefined)).catch(() => undefined);
  };
  const onVisibility = () => {
    visible.value = document.visibilityState !== 'hidden';
    if (!visible.value) cancelVoice();
  };
  document.addEventListener('visibilitychange', onVisibility);

  const stopChat = effect(() => {
    const v = view.value;
    if (v.utterances.length <= seenCpu) return;
    const fresh = v.utterances.slice(seenCpu).map((u, i): ChatLine => ({
      id: `cpu-${seenCpu + i}`,
      speaker: u.speaker,
      name: v.players.find((p) => p.id === u.speaker)?.name ?? '',
      text: u.text,
      you: false,
      ...addresseeOf(v, u.to),
      day: u.day,
      ...withPersonality(personalityOf(u.speaker)),
    }));
    seenCpu = v.utterances.length;
    chat.value = [...chat.peek(), ...fresh];
    const last = v.utterances[v.utterances.length - 1]!;
    pause(pauseAfter({ text: last.text, toYou: last.to === v.you }, base));
    for (const line of fresh) opts.reader?.say(line.speaker, line.text);
  });

  // 練習モード: 公開の事実とあなたの知識が変わったら推理し直す
  const refresh = () => {
    const v = view.value;
    const entries = v.log.slice(seenLog);
    const k = JSON.stringify(v.yourKnowledge);
    if (entries.length === 0 && k === seenKnowledge && wolf.value) return;
    seenLog = v.log.length;
    const knowledgeChanged = k !== seenKnowledge;
    seenKnowledge = k;
    inferring = inferring.then(async () => {
      if (entries.length) await brain.api.appendEntries(entries);
      if (knowledgeChanged) await brain.api.setKnowledge(v.yourKnowledge);
      const r = await brain.api.inferNow();
      wolf.value = {
        ...(wolf.value ?? {}),
        ...Object.fromEntries(Object.entries(r.value.wolf).map(([p, x]) => [p, x.display])),
      };
    });
  };
  const stopInfer = setup.mode === 'practice' ? effect(refresh) : () => undefined;

  // 練習モード: あなたが話せるときに、発言アドバイスを3件まで（出した文は少しの間出しにくくする）
  const advices = signal<ShownAdvice[]>([]);
  const shown: { adviceId: string; at: number }[] = [];
  let adviceKey = '';
  const stopAdvice =
    setup.mode === 'practice'
      ? effect(() => {
          const v = view.value;
          const canTalk = v.awaiting.kind === 'talk' && v.players.some((p) => p.you && p.alive);
          const key = canTalk ? `${v.day}:${v.log.length}` : '';
          if (key === adviceKey) return;
          adviceKey = key;
          if (!canTalk) {
            advices.value = [];
            return;
          }
          const now = Date.now();
          const picked = adviseNow({
            players: v.players.map((p) => p.id),
            names: Object.fromEntries(v.players.map((p) => [p.id, p.name])),
            you: v.you,
            day: v.day,
            phase: v.phase,
            log: v.log,
            regulation: setup.regulation,
            knowledge: v.yourKnowledge,
            ...opts.advice,
            now,
            seed: setup.seed + v.day * 100 + v.round,
            shown,
          });
          for (const a of picked) shown.push({ adviceId: a.id, at: now });
          advices.value = picked;
        })
      : () => undefined;

  const screen = computed((): SoloScreen => {
    const v = view.value;
    const nameOf = (p: string) => v.players.find((x) => x.id === p)?.name ?? p;
    const reported = new Set(
      v.log
        .filter((e) => (e.fact.kind === 'divine' || e.fact.kind === 'medium') && e.fact.by === v.you)
        .map((e) => `${e.fact.kind}:${'target' in e.fact ? e.fact.target : ''}`),
    );
    const unreported = v.yourKnowledge.privateResults
      .filter(isReportable)
      .filter((r) => !reported.has(`${r.kind}:${r.target}`))
      .map((r) => ({ target: nameOf(r.target), result: r.result }));
    return {
      gameId: v.gameId,
      roleCounts: ROLES.filter((r) => setup.regulation.roles[r] > 0).map((r) => ({
        role: r,
        label: ROLE_LABELS[r],
        count: setup.regulation.roles[r],
      })),
      playerCount: v.players.length,
      canCorrect: lastMine.value !== undefined && v.awaiting.kind === 'talk',
      canBackToTalk: v.awaiting.kind === 'vote' && v.phase === 'vote',
      day: v.day,
      phase: v.phase,
      round: v.round,
      rounds: v.rounds,
      mode: setup.mode,
      yourRole: v.yourRole,
      yourRoleLabel: ROLE_LABELS[v.yourRole],
      youAlive: v.players.find((p) => p.you)?.alive ?? false,
      players: v.players.map((p, i) => ({
        id: p.id,
        name: p.name,
        alive: p.alive,
        you: p.you,
        ...(i > 0 && opts.chars[i - 1]
          ? { personality: opts.chars[i - 1]!.personality, portrait: `/${opts.chars[i - 1]!.portrait.small}` }
          : {}),
      })),
      awaiting: v.awaiting,
      busy: acting.value || (v.busy && !stepping.value),
      flowing: flowing.value,
      stuck: stuck.value,
      talkOver: talkOver(v),
      chat: chat.value,
      unreported,
      mates: (v.yourKnowledge.wolfMates ?? []).map(nameOf),
      wishes: wishes.value,
      advices: advices.value,
      ...(opts.reader && HAS_CAST_VOICES ? { reader: opts.reader.state.value } : {}),
      // 音声認識のエンジンがないとき（モデルを一緒に配らないビルド）は声で話す入口を出さない
      ...(opts.speech && opts.speech.state.value.kind !== 'failed'
        ? {
            voice: {
              seats,
              recording: voice.value.recording,
              hearing: voice.value.hearing,
              target: voice.value.target,
              ready: opts.speech.state.value.kind === 'ready',
              speech: opts.speech.state.value,
              ...(voice.value.notice ? { notice: voice.value.notice } : {}),
            },
          }
        : {}),
      ...lastVoteOf(v, nameOf),
      ...summarize(
        v.players.map((p) => p.id),
        v.log,
        v.day,
        nameOf,
      ),
      ...(wolf.value ? { wolf: wolf.value } : {}),
      pending: pending.value.map(({ id, label }) => ({ id, label })),
      ...(v.winner ? { winner: v.winner } : {}),
      ...(v.revealedRoles ? { revealedRoles: v.revealedRoles } : {}),
    };
  });

  const you = () => view.value.you;
  const day = () => view.value.day;
  const nameOf = (p: string) => view.value.players.find((x) => x.id === p)?.name ?? p;
  const addMine = async (text: string): Promise<string> => {
    const line: ChatLine = {
      id: `you-${mine++}-${Date.now()}`,
      speaker: you(),
      name: nameOf(you()),
      text,
      you: true,
      day: day(),
    };
    chat.value = [...chat.value, line];
    // 訂正できるように、少し待ってから返事が来る
    pause(afterYou(base));
    await db.utterances.put({
      id: `${view.value.gameId}:${line.id}`,
      gameId: view.value.gameId,
      day: line.day,
      at: Date.now(),
      speaker: you(),
      speakerStatus: 'known',
      text,
    });
    return line.id;
  };
  const say = async (text: string, facts: Fact[]) => {
    lastMine.value = undefined;
    const chatId = await addMine(text);
    const mentions = facts.flatMap((f) => ('target' in f ? [f.target] : 'to' in f ? [f.to] : []));
    const talk: Fact = { kind: 'talk', day: day(), by: you(), mentions };
    const ids = await session.say([...facts, talk].map((fact): SaidFact => ({ fact })));
    lastMine.value = { chatId, ids, text, free: false };
  };
  /** 進める操作（投票へ・投票・夜の行動）。訂正はもうできない。 */
  const moving =
    <A extends unknown[]>(fn: (...args: A) => Promise<void>) =>
    (...args: A): Promise<void> => {
      lastMine.value = undefined;
      return fn(...args);
    };

  const play: SoloPlay = {
    screen,
    co: act((role: Role) =>
      say(`${ROLE_LABELS[role]}COします`, [{ kind: 'co', day: day(), by: you(), role }]),
    ),
    report: act(async () => {
      const v = view.value;
      const facts: Fact[] = [];
      const texts: string[] = [];
      const reported = new Set(
        v.log
          .filter((e) => (e.fact.kind === 'divine' || e.fact.kind === 'medium') && e.fact.by === v.you)
          .map((e) => `${e.fact.kind}:${'target' in e.fact ? e.fact.target : ''}`),
      );
      for (const r of v.yourKnowledge.privateResults.filter(isReportable)) {
        if (reported.has(`${r.kind}:${r.target}`)) continue;
        facts.push({ kind: r.kind, day: v.day, by: v.you, target: r.target, result: r.result });
        texts.push(
          `${r.kind === 'divine' ? '占い' : '霊能'}の結果、${nameOf(r.target)}さんは${COLOR[r.result]}でした`,
        );
      }
      if (facts.length) await say(texts.join('。'), facts);
    }),
    suspect: act((t: string) =>
      say(`${nameOf(t)}さんが怪しいと思います`, [
        { kind: 'relation', day: day(), from: you(), to: t as PlayerId, type: 'suspect' },
      ]),
    ),
    question: act(async (t: string, typed = '') => {
      lastMine.value = undefined;
      const all = t === ASK_ALL;
      const to = all ? view.value.players.filter((p) => !p.you && p.alive).map((p) => p.id) : [t as PlayerId];
      const body = typed.trim() || DEFAULT_QUESTION;
      // 誰に聞いたか分かるように、書いた文に相手の名前がなければ前に付ける
      const text = all
        ? body.includes('みんな')
          ? body
          : `みんな、${body}`
        : body.includes(nameOf(t))
          ? body
          : `${nameOf(t)}さん、${body}`;
      await addMine(text);
      const facts: Fact[] = all
        ? [{ kind: 'talk', day: day(), by: you(), mentions: [] }]
        : [
            { kind: 'relation', day: day(), from: you(), to: t as PlayerId, type: 'question' },
            { kind: 'talk', day: day(), by: you(), mentions: [t as PlayerId] },
          ];
      // 答えのあとの間は、答えの長さから決まる
      await session.ask(
        facts.map((fact): SaidFact => ({ fact })),
        to,
        questionTopicOf(body),
      );
    }),
    correct: async () => {
      let restored: string | undefined;
      await act(async () => {
        const m = lastMine.value;
        if (!m) return;
        lastMine.value = undefined;
        if (m.ids.length) await session.retract(m.ids);
        chat.value = chat.value.filter((c) => c.id !== m.chatId);
        pending.value = [];
        await db.utterances.delete(`${view.value.gameId}:${m.chatId}`);
        if (m.free) restored = m.text;
      })();
      return restored;
    },
    declareVote: act((t: string) =>
      say(`${nameOf(t)}さんに投票します`, [
        { kind: 'voteDeclare', day: day(), by: you(), target: t as PlayerId },
      ]),
    ),
    sayText: act(async (text: string, swipeTarget?: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      lastMine.value = undefined;
      const chatId = await addMine(trimmed);
      const r = await session.sayText(trimmed, swipeTarget ? { swipeTarget: swipeTarget as PlayerId } : {});
      lastMine.value = { chatId, ids: r.ids, text: trimmed, free: true };
      pending.value = [
        ...pending.value,
        ...r.pending.map((p, i) => ({
          id: `${Date.now()}-${i}`,
          label: describe(p.fact, nameOf),
          fact: p.fact,
          confidence: p.confidence ?? 0,
        })),
      ];
    }),
    voicePrepare: () => opts.speech?.prepare() ?? Promise.resolve(),
    voiceWake: () => opts.speech?.wake(),
    voiceRest() {
      cancelVoice();
      opts.speech?.rest();
    },
    voicePress() {
      const sp = opts.speech;
      if (!sp || voice.value.recording || voice.value.hearing) return;
      // 読み上げの声をマイクが拾わないように止める
      opts.reader?.stop();
      const mine = ++press;
      voice.value = { ...VOICE_IDLE, recording: true };
      starting = sp.start().then(
        () => true,
        (e: unknown) => {
          // 離したあとの voiceRelease も、この理由を出す
          startError = e;
          if (mine === press) voice.value = { ...VOICE_IDLE, notice: voiceFailed(e) };
          return false;
        },
      );
    },
    voiceTarget(target) {
      if (voice.value.recording) voice.value = { ...voice.value, target };
    },
    async voiceRelease() {
      const sp = opts.speech;
      if (!sp || !voice.value.recording) return;
      const mine = press;
      const { target } = voice.value;
      voice.value = { ...VOICE_IDLE, hearing: true, target };
      awaitingVoice.value = true;
      const limit = setTimeout(() => (awaitingVoice.value = false), HEARING_LIMIT_MS);
      let text: string | undefined;
      let notice: string | undefined;
      try {
        // 押してすぐ離しても、録音が始まってから止める
        if (!(await starting)) throw startError;
        const { final } = await sp.stop();
        if (final && final.confidence >= MISHEAR_BELOW && final.text.trim()) text = final.text;
        else notice = '聞き取れませんでした';
      } catch (e) {
        notice = voiceFailed(e);
      } finally {
        clearTimeout(limit);
        if (mine === press) {
          voice.value = { ...VOICE_IDLE, target, ...(notice ? { notice } : {}) };
          awaitingVoice.value = false;
        }
      }
      // 文字になる前に投票へ進んでいたら、もう発言できない
      if (text !== undefined && view.value.awaiting.kind === 'talk')
        await play.sayText(text, target ?? undefined);
    },
    confirm: act(async (id: string, yes: boolean) => {
      const p = pending.value.find((x) => x.id === id);
      pending.value = pending.value.filter((x) => x.id !== id);
      if (p && yes) {
        const ids = await session.say([{ fact: p.fact, confidence: p.confidence }]);
        const m = lastMine.value;
        if (m) lastMine.value = { ...m, ids: [...m.ids, ...ids] };
      }
    }),
    setFlowing(on) {
      stuck.value = false;
      flowing.value = on;
    },
    hold(on) {
      held.value = on;
    },
    toVote: moving(
      act(async () => {
        pending.value = [];
        await session.toVote();
      }),
    ),
    backToTalk: act(async () => {
      // 議論を使い切って投票に来たときは、すぐまた投票へ進まないように、話を止めて戻る
      if (view.value.round >= view.value.rounds) flowing.value = false;
      await session.backToTalk();
    }),
    vote: moving(act((t: string) => session.vote(t as PlayerId))),
    night: moving(act((t: string) => session.night(t as PlayerId))),
    close() {
      stopFlow();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      stopChat();
      stopInfer();
      stopWishes();
      stopAdvice();
      opts.close();
    },
  };
  return play;
}

/** いちばん新しい投票（決選があれば決選）の発表。 */
function lastVoteOf(v: SoloView, nameOf: (p: string) => string): { lastVote?: VoteAnnouncement } {
  const votes = v.log.flatMap((e) => (e.fact.kind === 'vote' ? [e.fact] : []));
  const last = votes[votes.length - 1];
  if (!last) return {};
  const same = votes.filter((f) => f.day === last.day && f.runoff === last.runoff);
  const counts = new Map<string, number>();
  for (const f of same) counts.set(f.target, (counts.get(f.target) ?? 0) + 1);
  const executed = v.log.find((e) => e.fact.kind === 'execute' && e.fact.day === last.day)?.fact;
  return {
    lastVote: {
      day: last.day,
      runoff: last.runoff,
      ballots: same.map((f) => ({ by: nameOf(f.by), target: nameOf(f.target) })),
      tally: [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([p, count]) => ({ name: nameOf(p), count })),
      ...(executed && 'target' in executed ? { executed: nameOf(executed.target) } : {}),
    },
  };
}

const isReportable = (r: PrivateResult): r is Extract<PrivateResult, { kind: 'divine' | 'medium' }> =>
  r.kind === 'divine' || r.kind === 'medium';

const withPersonality = (p: SoloPlayer['personality']) => (p ? { personality: p } : {});

/** 確認の問いの「〇〇」（定型）。 */
function describe(f: Fact, nameOf: (p: string) => string): string {
  switch (f.kind) {
    case 'co':
      return `${ROLE_LABELS[f.role]}CO`;
    case 'relation':
      return `${nameOf(f.to)}さんへの${RELATION_LABEL[f.type]}`;
    case 'voteDeclare':
      return `${nameOf(f.target)}さんへの投票の宣言`;
    case 'divine':
    case 'medium':
      return `${nameOf(f.target)}さんが${COLOR[f.result]}という結果`;
    default:
      return '発言';
  }
}
