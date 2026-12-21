/// <reference lib="webworker" />
import type { SpeechEngine, SpeechInitResult, SpeechSegment } from '@domain/ports/witcore';
import { ScriptedSpeechEngine, type ScriptedUtterance } from '@domain/ports/fakes';
import { exposeWorkerApi } from './client';

/**
 * speech Worker（REAL-02。設計 2.2・8・11.4）。音声認識のポート（TV-01）を Worker の中で使う。
 * いまは台本のエンジン（ScriptedSpeechEngine）で動かす。本物（witcore/speech）への差し替えは、モデルの配信元（DEC-03）が決まってから REAL-11 で行う。
 * 音声入力の画面を開いたときだけ起動し、閉じたら終了する（app/real/speech.ts）。
 */
/** 音声認識のエンジンがまだない（REAL-11 まで）。 */
export const SPEECH_UNAVAILABLE = 'この端末で使える音声認識のエンジンがまだありません';

export interface SpeechWorkerInit {
  /** 認識の補正に使う語（プレイヤー名・読み・役職名。speechHints で作る）。 */
  readonly hints: readonly string[];
  readonly lowMemory: boolean;
  /** 台本（REAL-11 までの仮のエンジン。画面テストと診断で使う）。 */
  readonly script?: readonly ScriptedUtterance[];
}

export interface StopResult {
  /** 確定した発言（なければ null）。 */
  readonly final: SpeechSegment | null;
  /** 録音中に届いた切れ目。 */
  readonly segments: readonly SpeechSegment[];
  /** 音声のバッファを捨てたか。 */
  readonly bufferCleared: boolean;
}

let engine: SpeechEngine | undefined;
let interim: SpeechSegment[] = [];
let all: SpeechSegment[] = [];

function need(): SpeechEngine {
  if (!engine) throw new Error('speech Worker が初期化されていない（init を先に呼ぶ）');
  return engine;
}

export const speechApi = {
  async init(opts: SpeechWorkerInit): Promise<SpeechInitResult & { readonly hints: number }> {
    engine?.dispose();
    engine = undefined;
    // 本物のエンジン（REAL-11）が入るまでは、台本がなければ使えないと答える。
    // 何も聞き取れない仮のエンジンを「使える」と見せない。
    if (!opts.script) throw new Error(SPEECH_UNAVAILABLE);
    engine = new ScriptedSpeechEngine(opts.script);
    const r = await engine.init({ lang: 'ja-JP', hints: opts.hints, lowMemory: opts.lowMemory });
    return { ...r, hints: opts.hints.length };
  },
  /** ボタンを押したとき。 */
  start(): void {
    interim = [];
    all = [];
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
    const final = await e.stop();
    const segments = all;
    interim = [];
    all = [];
    const bufferCleared = e instanceof ScriptedSpeechEngine ? e.bufferCleared : true;
    return { final, segments, bufferCleared };
  },
  dispose(): void {
    engine?.dispose();
    engine = undefined;
    interim = [];
    all = [];
  },
};

export type SpeechApi = typeof speechApi;

exposeWorkerApi(speechApi);
