import { invariant } from '../shared/assert';
import type {
  Embedder,
  EmbedderInitResult,
  SpeechEngine,
  SpeechInitOptions,
  SpeechInitResult,
  SpeechSegment,
} from './witcore';

/** 32bit の FNV-1a ハッシュ。 */
export function fnv1a(text: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export const FAKE_EMBEDDING_DIM = 256;

/**
 * フェイクの埋め込み（TV-01）。文字の1〜3グラムをハッシュで256次元（witcore のモデルと同じ）に散らし、長さ1にそろえる。
 * 同じ文は同じベクトル、共通の文字が多いほど近い。決定的で、モデルを読み込まない。
 */
export class FakeEmbedder implements Embedder {
  readonly dim = FAKE_EMBEDDING_DIM;

  init(_opts: { tier: 'standard' | 'light' }): Promise<EmbedderInitResult> {
    return Promise.resolve({ modelVersion: 'fake-ngram-1', dim: this.dim });
  }

  embed(texts: readonly string[]): Promise<Float32Array[]> {
    return Promise.resolve(texts.map((t) => this.embedOne(t)));
  }

  embedOne(text: string): Float32Array {
    const v = new Float32Array(this.dim);
    const s = text.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
    for (let n = 1; n <= 3; n++)
      for (let i = 0; i + n <= s.length; i++) {
        const h = fnv1a(s.slice(i, i + n));
        v[h % this.dim]! += (h & 0x80000000 ? -1 : 1) * n;
      }
    let norm = 0;
    for (const x of v) norm += x * x;
    norm = Math.sqrt(norm);
    if (norm > 0) for (let i = 0; i < v.length; i++) v[i] = v[i]! / norm;
    return v;
  }

  similarity(a: Float32Array, b: Float32Array): number {
    return cosine(a, b);
  }
}

export function cosine(a: Float32Array, b: Float32Array): number {
  invariant(a.length === b.length, '次元が違う');
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  if (na === 0 || nb === 0) return 0;
  return Math.max(-1, Math.min(1, dot / Math.sqrt(na * nb)));
}

/** 台本の1回分の発話（押してから離すまで）。 */
export interface ScriptedUtterance {
  /** 押している間に届く切れ目。 */
  readonly segments: readonly SpeechSegment[];
  /** 離したときに確定する文字起こし（聞き取れなければ null）。 */
  readonly final: SpeechSegment | null;
  /** 離してから文字になるまでの時間（ミリ秒。なければすぐ。待つのは speech Worker）。 */
  readonly delayMs?: number;
}

/**
 * 台本どおりに onSegment を呼ぶ音声認識（TV-01）。本物の witcore/speech をつなぐ（REAL-11）まで、
 * speech Worker と画面テストで使う（REAL-02）。
 */
export class ScriptedSpeechEngine implements SpeechEngine {
  private readonly queue: ScriptedUtterance[];
  private current: ScriptedUtterance | undefined;
  private disposed = false;
  /** 直前の stop() で音声のバッファを捨てたか（テスト用）。 */
  bufferCleared = true;
  /** 直前の stop() の結果を渡すまでに待つ時間。 */
  delayMs = 0;
  initOptions: SpeechInitOptions | undefined;

  constructor(
    script: readonly ScriptedUtterance[],
    private readonly mode: SpeechInitResult['mode'] = 'native-local',
  ) {
    this.queue = [...script];
  }

  init(opts: SpeechInitOptions): Promise<SpeechInitResult> {
    this.initOptions = opts;
    return Promise.resolve({ mode: opts.lowMemory ? 'native-local' : this.mode, modelVersion: 'scripted-1' });
  }

  start(onSegment: (s: SpeechSegment) => void): void {
    invariant(!this.disposed, '破棄済み');
    invariant(this.current === undefined, '録音中');
    this.current = this.queue.shift() ?? { segments: [], final: null };
    this.bufferCleared = false;
    for (const s of this.current.segments) onSegment(s);
  }

  stop(): Promise<SpeechSegment | null> {
    const u = this.current;
    this.current = undefined;
    this.bufferCleared = true;
    this.delayMs = u?.delayMs ?? 0;
    return Promise.resolve(u?.final ?? null);
  }

  dispose(): void {
    this.disposed = true;
    this.current = undefined;
    this.bufferCleared = true;
  }

  get remaining(): number {
    return this.queue.length;
  }
}
