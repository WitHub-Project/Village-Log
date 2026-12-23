import { appDb } from '../shell';
import { getSetting, putSetting } from '@storage/schema';

/**
 * 読み上げ（UX-01。仕様 3.2・8.1、F-12）。端末の speechSynthesis を使い、日本語の声だけを選ぶ。
 * 同じ内容は1日に1回しか読まない（リアル支援の通知）。声は端末の中で作るものを先に選ぶ
 * （ブラウザが外のサーバーで作る声も、利用者が選べば使う。プライバシーポリシーの「音声の扱い」）。
 */
export interface TtsSettings {
  /** リアルの村で、矛盾とアドバイスの先頭1件を読む。 */
  readonly real: boolean;
  /** ソロで CPU のセリフを読む。 */
  readonly solo: boolean;
  /** 使う声（voiceURI。なければ日本語の最初の声）。 */
  readonly voice?: string;
}
export const TTS_KEY = 'tts';
export const TTS_DEFAULT: TtsSettings = { real: false, solo: false };

/** 読み上げを使う設定か（使わない人の端末では、読み上げの機能に触らない）。 */
let wanted = false;
const isOn = (t: TtsSettings) => t.real || t.solo;

export async function loadTts(): Promise<TtsSettings> {
  const t = await getSetting<TtsSettings>(await appDb(), TTS_KEY, TTS_DEFAULT);
  wanted = isOn(t);
  return t;
}
export async function saveTts(t: TtsSettings): Promise<void> {
  wanted = isOn(t);
  await putSetting(await appDb(), TTS_KEY, t);
}

interface VoiceLike {
  readonly name: string;
  readonly lang: string;
  readonly voiceURI: string;
  /** 端末の中で作る声か（false はブラウザが外のサーバーで作る声）。 */
  readonly localService?: boolean;
}
interface SynthLike {
  readonly speaking?: boolean;
  getVoices(): readonly VoiceLike[];
  speak(u: unknown): void;
  cancel(): void;
}
export interface TtsDeps {
  readonly synth?: SynthLike;
  readonly makeUtterance?: (text: string) => {
    lang: string;
    pitch: number;
    rate: number;
    voice: unknown;
  };
  /** 音を出せるようになるまで待つ口（なければすぐ読む）。 */
  readonly gate?: SpeechGate;
}

/**
 * iPhone・iPad の Safari は、画面を押した操作の中で一度読み始めるまで、読み上げを知らせずに捨てる（ADR 0034）。
 * それまでの読み上げは最後の1つだけ取っておき、次に押したときに読む。
 */
export interface SpeechGate {
  /** 開いていればすぐ、まだなら押したときに読む。 */
  run(job: () => void): void;
  /** 押した操作の中で呼ぶ。待っている読み上げがなければ blank（音のない読み上げ）で開ける。 */
  open(blank: () => void): void;
  /** 待っている読み上げをやめる。 */
  drop(): void;
}
export function createGate(): SpeechGate {
  let opened = false;
  let waiting: (() => void) | undefined;
  return {
    run(job) {
      if (opened) job();
      else waiting = job;
    },
    open(blank) {
      if (opened) return;
      opened = true;
      const job = waiting ?? blank;
      waiting = undefined;
      job();
    },
    drop() {
      waiting = undefined;
    },
  };
}
const pageGate = createGate();

const defaults = (): TtsDeps =>
  typeof window !== 'undefined' &&
  'speechSynthesis' in window &&
  typeof SpeechSynthesisUtterance !== 'undefined'
    ? {
        synth: window.speechSynthesis,
        makeUtterance: (text) => new SpeechSynthesisUtterance(text),
        gate: pageGate,
      }
    : {};

/**
 * アプリを開いたときに1回呼ぶ。読み上げを使う設定なら、最初に画面を押したときに音を出せるようにする。
 * 画面を隠したら読み上げをやめる（途中で止まったまま残ると、次の読み上げが始まらない）。
 */
export function prepareSpeech(): void {
  const { synth, makeUtterance } = defaults();
  if (!synth || !makeUtterance) return;
  void loadTts().catch(() => undefined);
  window.addEventListener(
    'click',
    (e) => {
      if (wanted && e.isTrusted) pageGate.open(() => synth.speak(makeUtterance('')));
    },
    { capture: true },
  );
  document.addEventListener('visibilitychange', () => {
    if (wanted && document.visibilityState === 'hidden') synth.cancel();
  });
}

const japanese = (synth: SynthLike | undefined) =>
  (synth?.getVoices() ?? []).filter((v) => v.lang.toLowerCase().startsWith('ja'));

/** 声のよさの目安。端末の中の声を先にし、iPhone の簡易版（super-compact）と機械的な声（eloquence）は後にする。 */
function rank(v: VoiceLike): number {
  const uri = v.voiceURI.toLowerCase();
  const quality = /super-compact|eloquence/.test(uri)
    ? 0
    : uri.includes('premium')
      ? 3
      : uri.includes('enhanced')
        ? 2
        : 1;
  return (v.localService === false ? 0 : 10) + quality;
}
const better = (a: VoiceLike, b: VoiceLike) => (rank(b) > rank(a) ? b : a);

/** 同じ名前の声が並ぶとき（iPhone の Kyoko など）は、いちばんよい1つだけを残す（ADR 0034）。 */
function distinct(voices: readonly VoiceLike[]): VoiceLike[] {
  const byName = new Map<string, VoiceLike>();
  for (const v of voices) {
    const kept = byName.get(v.name);
    byName.set(v.name, kept ? better(kept, v) : v);
  }
  return [...byName.values()];
}

/** 選んだ声。一覧から外した同じ名前の声を選んであれば残した声、なければ undefined（自動）。 */
function chosen(voices: readonly VoiceLike[], voiceId: string | undefined): VoiceLike | undefined {
  const saved = voices.find((v) => v.voiceURI === voiceId);
  return saved && distinct(voices).find((v) => v.name === saved.name);
}

/** 日本語の声（設定画面の選択肢）。 */
export function japaneseVoices(deps: TtsDeps = defaults()): { readonly name: string; readonly id: string }[] {
  return distinct(japanese(deps.synth)).map((v) => ({ name: v.name, id: v.voiceURI }));
}

/** 設定画面で選ばれている声（自動なら空文字）。 */
export function chosenVoiceId(voiceId: string | undefined, deps: TtsDeps = defaults()): string {
  return chosen(japanese(deps.synth), voiceId)?.voiceURI ?? '';
}

export interface Speaker {
  readonly available: boolean;
  speak(text: string, opts?: { readonly pitch?: number; readonly rate?: number }): void;
  /** 同じ内容をその日に読んでいなければ読む。 */
  speakOnce(day: number, text: string): boolean;
  /** 声を試す（押した操作の中で呼ぶ）。 */
  tryOut(text: string): void;
  /** 読み上げの途中か。 */
  speaking(): boolean;
  stop(): void;
}

export function createSpeaker(voiceId: string | undefined, deps: TtsDeps = defaults()): Speaker {
  const { synth, makeUtterance, gate } = deps;
  const read = new Set<string>();
  const say = (text: string, opts: { readonly pitch?: number; readonly rate?: number } = {}) => {
    if (!synth || !makeUtterance) return;
    const voices = japanese(synth);
    const voice = chosen(voices, voiceId) ?? (voices.length ? voices.reduce(better) : undefined);
    const u = makeUtterance(text);
    u.lang = 'ja-JP';
    u.pitch = opts.pitch ?? 1;
    u.rate = opts.rate ?? 1;
    if (voice) u.voice = voice;
    synth.speak(u);
  };
  const speak: Speaker['speak'] = (text, opts) => {
    if (gate) gate.run(() => say(text, opts));
    else say(text, opts);
  };
  return {
    available: synth !== undefined,
    speak,
    speakOnce(day, text) {
      const key = `${day}:${text}`;
      if (read.has(key)) return false;
      read.add(key);
      speak(text);
      return true;
    },
    tryOut(text) {
      if (synth?.speaking) return;
      gate?.drop();
      gate?.open(() => undefined);
      say(text);
    },
    speaking: () => synth?.speaking ?? false,
    stop() {
      gate?.drop();
      synth?.cancel();
    },
  };
}

/** 声の一覧が変わったら知らせる（端末によっては後から届く）。 */
export function onVoicesChanged(cb: () => void): () => void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return () => undefined;
  const s = window.speechSynthesis;
  s.addEventListener('voiceschanged', cb);
  return () => s.removeEventListener('voiceschanged', cb);
}
