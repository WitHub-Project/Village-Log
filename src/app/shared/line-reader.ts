import { signal, type ReadonlySignal } from '@preact/signals';
import type { CharacterVoice } from '@domain/voice/cast';
import { callback, createWorkerClient } from '@workers/client';
import type { VoiceApi, VoiceClip } from '@workers/voice.worker';
import type { Speaker } from './tts';
import { openVoiceOutput, type VoiceOutput } from './voice-output';

/**
 * ソロの CPU のセリフを読む（UX-25。ADR 0038）。キャラごとの声で読み、声のモデルを使えないときは端末の声で読む。
 */
export type ReaderState =
  /** 声を取っている・読み込んでいる。downloadBytes は取る大きさ（端末にあれば0、調べる前は undefined）。 */
  | { readonly kind: 'preparing'; readonly downloadBytes?: number }
  | { readonly kind: 'ready' }
  /** 声はあるが、端末の音の出口が動いていない。次に画面を押したら、最後のセリフから読む（UX-27）。 */
  | { readonly kind: 'muted' }
  /** 声のモデルを使えない（端末の声で読む）。 */
  | { readonly kind: 'device' };

export interface LineReader {
  readonly state: ReadonlySignal<ReaderState>;
  /** セリフを読む。前のセリフの途中なら、そのあとに読む。 */
  say(by: string, text: string): void;
  /** 読んでいる途中か（次のセリフを待つか）。 */
  speaking(): boolean;
  stop(): void;
  close(): void;
}

/** キャラごとの声を使えるか。声のモデルを一緒に配っているビルド（ADR 0018）で、音を鳴らせるブラウザのとき。 */
export const HAS_CAST_VOICES =
  import.meta.env['VITE_SPEECH_MODELS'] === '1' && typeof AudioContext !== 'undefined';

/** 端末の声で読む。声の高さと速さだけを、性格の目安で変える。 */
export function deviceReader(
  speaker: Speaker,
  voices: Readonly<Record<string, { readonly pitch: number; readonly rate: number }>>,
): LineReader {
  return {
    state: signal<ReaderState>({ kind: 'device' }),
    say: (by, text) => speaker.speak(text, voices[by] ?? {}),
    speaking: () => speaker.speaking(),
    stop: () => speaker.stop(),
    close: () => speaker.stop(),
  };
}

/** セリフを声にする口（voice Worker）。 */
export interface VoiceEngine {
  status(): Promise<{ readonly downloadBytes: number }>;
  prepare(): Promise<void>;
  speak(text: string, voice: CharacterVoice): Promise<VoiceClip>;
  close(): void;
}

function openVoiceEngine(): VoiceEngine {
  const client = createWorkerClient<VoiceApi>(
    () => new Worker(new URL('../../workers/voice.worker.ts', import.meta.url), { type: 'module' }),
  );
  return {
    status: () => client.api.status(),
    prepare: () => client.api.prepare(callback(() => undefined)),
    speak: (text, voice) => client.api.speak(text, voice),
    close: () => client.terminate(),
  };
}

/** 1つのセリフを声にするのを待つ長さ。これを過ぎたら、声を作る処理が止まったとみなす。 */
const SPEAK_LIMIT_MS = 10_000;
/** 続けてこれだけ声にできなければ、端末の声に切り替える（読むところのない文が1つあるだけなら切り替えない）。 */
const MISSES = 3;

export interface CastReaderOptions {
  /** 話す人ごとの声。 */
  readonly voices: Readonly<Record<string, CharacterVoice>>;
  /** 声のモデルを使えないときに読む。 */
  readonly fallback: Pick<LineReader, 'say' | 'speaking' | 'stop' | 'close'>;
  /** テストで差し替える。 */
  readonly engine?: VoiceEngine;
  readonly output?: VoiceOutput;
  readonly speakLimitMs?: number;
}

interface Line {
  readonly by: string;
  readonly text: string;
}

/** キャラごとの声で読む。開いている間は、画面を押すたびに音を出せるようにする。 */
export function castReader(opts: CastReaderOptions): LineReader & { unlock(): void } {
  const { voices, fallback } = opts;
  const engine = opts.engine ?? openVoiceEngine();
  const output = opts.output ?? openVoiceOutput();
  const state = signal<ReaderState>({ kind: 'preparing' });
  let closed = false;
  let queue: Line[] = [];
  let busy = false;
  /** 続けて声にできなかった数。 */
  let misses = 0;
  /** 止めるたびに増やす（作りかけの声を捨てる）。 */
  let round = 0;

  /** 声のモデルをあきらめ、残りを端末の声で読む。 */
  const giveUp = (rest: readonly Line[]) => {
    state.value = { kind: 'device' };
    engine.close();
    queue = [];
    for (const l of rest) fallback.say(l.by, l.text);
  };

  /** 声にする。できなければ undefined、処理が止まっていれば 'hung'。 */
  const make = async (line: Line, voice: CharacterVoice) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<'hung'>((resolve) => {
      timer = setTimeout(() => resolve('hung'), opts.speakLimitMs ?? SPEAK_LIMIT_MS);
    });
    const clip = await Promise.race([engine.speak(line.text, voice).catch(() => undefined), limit]);
    clearTimeout(timer);
    return clip;
  };

  /** 鳴らす。音の出口を作れずに例外になっても、鳴らせなかったことにする（読んでいる途中のまま残さない。UX-31）。 */
  const play = async (clip: VoiceClip, rate: number): Promise<boolean> => {
    try {
      return await output.play(clip, rate);
    } catch {
      return false;
    }
  };

  const run = async () => {
    if (busy || state.value.kind !== 'ready') return;
    busy = true;
    for (let line = queue.shift(); line; line = queue.shift()) {
      const mine = round;
      const voice = voices[line.by];
      if (!voice) continue;
      const clip = await make(line, voice);
      if (closed) return;
      misses = clip === undefined ? misses + 1 : 0;
      // 画面を離れて止めたときは、時間切れだけでは決めない（戻るまで処理が進まないため）
      if ((clip === 'hung' && mine === round) || misses >= MISSES) {
        busy = false;
        return giveUp(mine === round ? [line, ...queue] : queue);
      }
      // 読むところのない文などは飛ばす（1つの失敗で、あとのセリフを止めない）
      if (!clip || clip === 'hung' || mine !== round) continue;
      const played = await play(clip, voice.size);
      if (played || mine !== round) continue;
      queue = [queue.at(-1) ?? line];
      state.value = { kind: 'muted' };
      break;
    }
    busy = false;
  };

  const prepare = async () => {
    try {
      const { downloadBytes } = await engine.status();
      if (closed) return;
      state.value = { kind: 'preparing', downloadBytes };
      await engine.prepare();
      if (closed) return;
      state.value = { kind: 'ready' };
      void run();
    } catch {
      if (!closed) giveUp(queue);
    }
  };
  void prepare();

  const stop = () => {
    round++;
    queue = [];
    output.stop();
    fallback.stop();
  };
  const unlock = () => {
    output.unlock();
    if (state.value.kind !== 'muted') return;
    state.value = { kind: 'ready' };
    void run();
  };
  const onClick = (e: MouseEvent) => {
    if (e.isTrusted) unlock();
  };
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') stop();
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('click', onClick, { capture: true });
    document.addEventListener('visibilitychange', onVisibility);
  }

  return {
    state,
    say(by, text) {
      const { kind } = state.value;
      if (kind === 'device') return fallback.say(by, text);
      // 読めない間のセリフは、最後の1つだけ取っておく（追いかけて読み続けないように）
      if (kind !== 'ready') queue = [];
      queue.push({ by, text });
      void run();
    },
    speaking() {
      const s = state.value;
      if (s.kind === 'device') return fallback.speaking();
      if (s.kind === 'ready') return busy || queue.length > 0;
      // 取っている間と、音を出せない間は、議論を待たせない
      return s.kind === 'preparing' && queue.length > 0 && !s.downloadBytes;
    },
    stop,
    unlock,
    close() {
      if (closed) return;
      closed = true;
      stop();
      if (typeof document !== 'undefined') {
        document.removeEventListener('click', onClick, { capture: true });
        document.removeEventListener('visibilitychange', onVisibility);
      }
      output.close();
      engine.close();
      fallback.close();
    },
  };
}
