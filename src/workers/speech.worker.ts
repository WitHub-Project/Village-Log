/// <reference lib="webworker" />
import type { SpeechEngine, SpeechInitResult, SpeechSegment } from '@domain/ports/witcore';
import { ScriptedSpeechEngine, type ScriptedUtterance } from '@domain/ports/fakes';
import { exposeWorkerApi } from './client';
import { ModelStore, type OnProgress } from './model-store';
import { NO_SOUND, PortAudio } from './port-audio';
import { speechFiles } from './speech-models';

/**
 * speech Worker（REAL-02・REAL-11・REAL-13。設計 2.2・8・11.4）。音声認識のポート（TV-01）を Worker の中で使う。
 * - 本物（speech-engine.ts）: status で要る容量を答え、prepare でモデルを取って読み込む。モデルを
 *   一緒に配らないビルド（VITE_SPEECH_MODELS がない。ADR 0018）では「使えない」と答える
 * - 台本（ScriptedSpeechEngine）: 画面テストと診断だけが使う
 * 音声入力の画面を開いたときだけ起動し、閉じたら終了する（app/real/speech.ts）。
 */
/** 音声認識のエンジンがない（モデルを一緒に配らないビルド）。 */
export const SPEECH_UNAVAILABLE = 'この端末で使える音声認識のエンジンがまだありません';

/** これより短く押したときは、音が届かなくても失敗とみなさない。 */
const NO_SOUND_AFTER_MS = 500;

const HAS_MODELS = import.meta.env['VITE_SPEECH_MODELS'] === '1';

export interface SpeechWorkerInit {
  /** 認識の補正に使う語（プレイヤー名・読み・役職名。speechHints で作る）。 */
  readonly hints: readonly string[];
  readonly lowMemory: boolean;
}

export type SpeechReady = SpeechInitResult & { readonly hints: number };

export interface StopResult {
  /** 確定した発言（なければ null）。 */
  readonly final: SpeechSegment | null;
  /** 録音中に届いた切れ目。 */
  readonly segments: readonly SpeechSegment[];
  /** 音声のバッファを捨てたか。 */
  readonly bufferCleared: boolean;
}

let engine: SpeechEngine | undefined;
const store = new ModelStore(self.location.origin, speechFiles);
const audio = new PortAudio();
let interim: SpeechSegment[] = [];
let all: SpeechSegment[] = [];
let pressedAt = 0;

function need(): SpeechEngine {
  if (!engine) throw new Error('speech Worker が初期化されていない（prepare を先に呼ぶ）');
  return engine;
}

export const speechApi = {
  /** 使えるようにするのに、あと何バイト取るか。 */
  async status(): Promise<{ readonly downloadBytes: number }> {
    if (!HAS_MODELS) throw new Error(SPEECH_UNAVAILABLE);
    // 前の音声認識のモデル（約160MB）が残っていれば、ここで消す
    await store.prune();
    const missing = await store.missing();
    return { downloadBytes: missing.reduce((n, f) => n + f.size, 0) };
  },
  /** モデルを取り（端末にあれば取らない）、読み込む。失敗したらもう一度呼べる。 */
  async prepare(opts: SpeechWorkerInit, onProgress: OnProgress): Promise<SpeechReady> {
    if (!HAS_MODELS) throw new Error(SPEECH_UNAVAILABLE);
    await store.download(onProgress);
    // 推論の実行環境ごと、使うときだけ読み込む
    const { createEngine } = await import('./speech-engine');
    engine?.dispose();
    engine = undefined;
    const e = createEngine(store, audio);
    try {
      const r = await e.init({ lang: 'ja-JP', ...opts });
      engine = e;
      return { ...r, hints: opts.hints.length };
    } catch (err) {
      e.dispose();
      throw err;
    }
  },
  /** 台本のエンジンで使う（画面テストと診断）。 */
  async initScripted(opts: SpeechWorkerInit, script: readonly ScriptedUtterance[]): Promise<SpeechReady> {
    engine?.dispose();
    engine = new ScriptedSpeechEngine(script);
    const r = await engine.init({ lang: 'ja-JP', ...opts });
    return { ...r, hints: opts.hints.length };
  },
  /** マイクの音が届く口（マイクを開くたびに渡す）。 */
  attachAudio(port: MessagePort): void {
    audio.attach(port);
  },
  /** ボタンを押したとき。n は押した回の番号（マイクの音と合わせる）。 */
  start(n = 0): void {
    interim = [];
    all = [];
    audio.expect(n);
    pressedAt = performance.now();
    need().start((s) => {
      interim.push(s);
      all.push(s);
    });
  },
  /** 録音中の切れ目（前に呼んだときから）。 */
  segments(): SpeechSegment[] {
    const out = interim;
    interim = [];
    return out;
  },
  /** ボタンを離したとき。音声のバッファはエンジンの中で捨てる。 */
  async stop(): Promise<StopResult> {
    const e = need();
    const heldMs = performance.now() - pressedAt;
    const final = await e.stop();
    if (!(e instanceof ScriptedSpeechEngine) && !audio.sound && heldMs >= NO_SOUND_AFTER_MS)
      throw new Error(NO_SOUND);
    if (e instanceof ScriptedSpeechEngine && e.delayMs) {
      const { delayMs } = e;
      await new Promise((r) => setTimeout(r, delayMs));
    }
    const segments = all;
    interim = [];
    all = [];
    // 本物は stop の中でゼロで埋める（press-engine.ts）
    const bufferCleared = e instanceof ScriptedSpeechEngine ? e.bufferCleared : true;
    return { final, segments, bufferCleared };
  },
  dispose(): void {
    engine?.dispose();
    engine = undefined;
    audio.close();
    interim = [];
    all = [];
  },
};

export type SpeechApi = typeof speechApi;

exposeWorkerApi(speechApi);
