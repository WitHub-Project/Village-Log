import { appDb } from '../shell';
import { getSetting, putSetting } from '@storage/schema';

/**
 * 読み上げ（UX-01。仕様 3.2・8.1、F-12）。端末の speechSynthesis を使い、日本語の声だけを選ぶ。
 * 同じ内容は1日に1回しか読まない（リアル支援の通知）。音声は端末の外へ出さない。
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

export async function loadTts(): Promise<TtsSettings> {
  return getSetting<TtsSettings>(await appDb(), TTS_KEY, TTS_DEFAULT);
}
export async function saveTts(t: TtsSettings): Promise<void> {
  await putSetting(await appDb(), TTS_KEY, t);
}

interface VoiceLike {
  readonly name: string;
  readonly lang: string;
  readonly voiceURI: string;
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
}

const defaults = (): TtsDeps =>
  typeof window !== 'undefined' &&
  'speechSynthesis' in window &&
  typeof SpeechSynthesisUtterance !== 'undefined'
    ? {
        synth: window.speechSynthesis,
        makeUtterance: (text) => new SpeechSynthesisUtterance(text),
      }
    : {};

/** 日本語の声（設定画面の選択肢）。 */
export function japaneseVoices(deps: TtsDeps = defaults()): { readonly name: string; readonly id: string }[] {
  return (deps.synth?.getVoices() ?? [])
    .filter((v) => v.lang.toLowerCase().startsWith('ja'))
    .map((v) => ({ name: v.name, id: v.voiceURI }));
}

export interface Speaker {
  readonly available: boolean;
  speak(text: string, opts?: { readonly pitch?: number; readonly rate?: number }): void;
  /** 同じ内容をその日に読んでいなければ読む。 */
  speakOnce(day: number, text: string): boolean;
  /** 読み上げの途中か。 */
  speaking(): boolean;
  stop(): void;
}

export function createSpeaker(voiceId: string | undefined, deps: TtsDeps = defaults()): Speaker {
  const { synth, makeUtterance } = deps;
  const read = new Set<string>();
  const speak = (text: string, opts: { readonly pitch?: number; readonly rate?: number } = {}) => {
    if (!synth || !makeUtterance) return;
    const voices = synth.getVoices().filter((v) => v.lang.toLowerCase().startsWith('ja'));
    const voice = voices.find((v) => v.voiceURI === voiceId) ?? voices[0];
    const u = makeUtterance(text);
    u.lang = 'ja-JP';
    u.pitch = opts.pitch ?? 1;
    u.rate = opts.rate ?? 1;
    if (voice) u.voice = voice;
    synth.speak(u);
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
    speaking: () => synth?.speaking ?? false,
    stop: () => synth?.cancel(),
  };
}

/** 声の一覧が変わったら知らせる（端末によっては後から届く）。 */
export function onVoicesChanged(cb: () => void): () => void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return () => undefined;
  const s = window.speechSynthesis;
  s.addEventListener('voiceschanged', cb);
  return () => s.removeEventListener('voiceschanged', cb);
}
