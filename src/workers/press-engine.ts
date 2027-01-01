import { Segmenter, VAD_WINDOW, type AudioSource, type SegmentEvent } from '@withub-project/witcore/speech';
import type { SpeechEngine, SpeechInitOptions, SpeechInitResult, SpeechSegment } from '@domain/ports/witcore';

/** 読み込んだモデル。 */
export interface PressModels {
  readonly modelVersion: string;
  readonly vad: {
    process(window: Float32Array): Promise<number>;
    reset(): void;
    release(): Promise<void>;
  };
  /** 1つの発話を文字にする（聞き取れなければ空）。 */
  readonly transcribe: (samples: Float32Array) => Promise<string>;
  readonly release: () => Promise<void>;
}

/** この音声認識は信頼度を返さない。文字になったものは聞き取れたとみなす（ADR 0042）。 */
export const HEARD = 1;

/** ボタンを押してから離すまでの1回分。 */
interface Press {
  readonly segmenter: Segmenter;
  readonly onSegment: (s: SpeechSegment) => void;
  readonly segments: SpeechSegment[];
  /** 1窓に足りない端数。 */
  readonly rest: Float32Array;
  restLength: number;
  started: Promise<void>;
  accepting: boolean;
  failure?: { readonly error: unknown };
}

/**
 * 押している間の音を文字にする（REAL-13。ADR 0042）。witcore の createSpeechEngine は文字起こしの部品を
 * 選べないので、発話区間の検出と区切りの部品を組み合わせる。
 * - 無音で区切れるたびに文字にする。離したときは、残りを文字にしてから全体を返す
 * - 録音や認識の失敗は stop の reject で伝える
 * - 音は使い終わるたびにゼロで埋める（設計 11.4）
 */
export class PressEngine implements SpeechEngine {
  #models: PressModels | undefined;
  #press: Press | undefined;
  #stopping: Promise<void> | undefined;
  #disposed = false;
  /** VAD は状態を持つので、窓の処理と片付けを1列に並べる。 */
  #queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly audio: AudioSource,
    private readonly load: (hints: readonly string[]) => Promise<PressModels>,
  ) {}

  async init({ hints = [] }: SpeechInitOptions): Promise<SpeechInitResult> {
    const models = await this.load(hints);
    if (this.#disposed) {
      await release(models);
      throw new Error('音声認識は終わっている');
    }
    this.#models = models;
    return { mode: 'chibi-asr-v2', modelVersion: models.modelVersion };
  }

  start(onSegment: (s: SpeechSegment) => void): void {
    if (!this.#models) throw new Error('音声認識を読み込んでいない');
    if (this.#press) throw new Error('前の録音が終わっていない');
    const p: Press = {
      segmenter: new Segmenter(),
      onSegment,
      segments: [],
      rest: new Float32Array(VAD_WINDOW),
      restLength: 0,
      started: Promise.resolve(),
      accepting: true,
    };
    this.#press = p;
    const begin = () => this.audio.start((samples) => this.#accept(p, samples));
    // 前の録音を止めている間なら、止まってから始める。失敗は stop で伝える
    p.started = (async () => {
      if (this.#stopping) await this.#stopping;
      await begin();
    })().catch((error: unknown) => {
      p.failure ??= { error };
    });
  }

  async stop(): Promise<SpeechSegment | null> {
    const p = this.#press;
    if (!p) return null;
    this.#press = undefined;
    const halted = p.started
      .then(() => this.audio.stop())
      .catch((error: unknown) => {
        p.failure ??= { error };
      });
    this.#stopping = halted;
    await halted;
    if (this.#stopping === halted) this.#stopping = undefined;
    p.accepting = false;
    void this.#work(p, (m) => this.#handle(p, m, p.segmenter.flush()));
    await this.#clear(p);
    if (p.failure) throw p.failure.error;
    return join(p.segments);
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    const p = this.#press;
    this.#press = undefined;
    if (p) {
      p.accepting = false;
      p.failure = { error: new Error('音声認識は終わっている') };
      void p.started.then(() => this.audio.stop()).catch(() => undefined);
      void this.#clear(p);
    }
    const models = this.#models;
    if (models) this.#queue = this.#queue.then(() => release(models));
    this.#models = undefined;
  }

  #accept(p: Press, samples: Float32Array): void {
    if (!p.accepting) return;
    for (let i = 0; i < samples.length;) {
      const part = samples.subarray(i, i + VAD_WINDOW - p.restLength);
      p.rest.set(part, p.restLength);
      p.restLength += part.length;
      i += part.length;
      if (p.restLength < VAD_WINDOW) return;
      p.restLength = 0;
      const window = p.rest.slice();
      void this.#work(p, async (m) => {
        const prob = await m.vad.process(window);
        // 渡した窓は Segmenter が使い終わるとゼロで埋める
        await this.#handle(p, m, p.segmenter.push(window, prob));
      }).then(() => {
        if (p.failure) window.fill(0);
      });
    }
  }

  async #handle(p: Press, models: PressModels, events: readonly SegmentEvent[]): Promise<void> {
    for (const ev of events) {
      if (ev.type !== 'end') continue;
      try {
        const text = (await models.transcribe(ev.samples)).trim();
        if (!text) continue;
        const s = { text, confidence: HEARD, startMs: Math.max(0, ev.atMs - ev.durationMs), endMs: ev.atMs };
        p.segments.push(s);
        p.onSegment(s);
      } finally {
        ev.samples.fill(0);
      }
    }
  }

  /** この回の処理を並べる。失敗したら残りを飛ばし、stop で伝える。 */
  #work(p: Press, work: (m: PressModels) => Promise<void>): Promise<void> {
    const models = this.#models;
    this.#queue = this.#queue.then(async () => {
      if (p.failure || !models) return;
      try {
        await work(models);
      } catch (error) {
        p.failure = { error };
      }
    });
    return this.#queue;
  }

  #clear(p: Press): Promise<void> {
    const models = this.#models;
    this.#queue = this.#queue.then(() => {
      p.segmenter.reset();
      p.rest.fill(0);
      models?.vad.reset();
    });
    return this.#queue;
  }
}

const release = async (m: PressModels): Promise<void> => {
  await Promise.allSettled([m.vad.release(), m.release()]);
};

/** 区切りごとの文字を、押している間の全体にする。 */
function join(segments: readonly SpeechSegment[]): SpeechSegment | null {
  const first = segments[0];
  const last = segments.at(-1);
  if (!first || !last) return null;
  return {
    text: segments.map((s) => s.text).join(''),
    confidence: HEARD,
    startMs: first.startMs,
    endMs: last.endMs,
  };
}
