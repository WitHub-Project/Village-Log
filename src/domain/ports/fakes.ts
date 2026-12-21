import { invariant } from '../shared/assert';
import type {
  Candidate,
  Embedder,
  EmbedderInitResult,
  Ranked,
  ScoringConfig,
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

export const FAKE_EMBEDDING_DIM = 384;

/**
 * フェイクの埋め込み（TV-01）。文字の1〜3グラムをハッシュで384次元に散らし、長さ1にそろえる。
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

/**
 * 採点の参照実装（TV-01）。点数は重み付きの和。点数の高い順に、型ごとに perGroup 件まで、合計 total 件まで選ぶ。
 * 同点は seed があれば seed と id から決めた順、なければ id の順。topFactors は寄与が正の要素を大きい順に3つまで。
 */
export function referenceRank<F extends string>(
  cands: readonly Candidate<F>[],
  cfg: ScoringConfig<F>,
  seed?: number,
): Ranked[] {
  const scored = cands.map((c) => {
    const contributions = (Object.keys(cfg.weights) as F[]).map((f) => ({
      f,
      v: (cfg.weights[f] ?? 0) * (c.features[f] ?? 0),
    }));
    const score = contributions.reduce((s, x) => s + x.v, 0);
    const topFactors = contributions
      .filter((x) => x.v > 0)
      .sort((x, y) => y.v - x.v || (x.f < y.f ? -1 : 1))
      .slice(0, 3)
      .map((x) => x.f);
    const tie = seed === undefined ? 0 : fnv1a(c.id, fnv1a(String(seed)));
    return { c, score, topFactors, tie };
  });
  scored.sort(
    (x, y) => y.score - x.score || x.tie - y.tie || (x.c.id < y.c.id ? -1 : x.c.id > y.c.id ? 1 : 0),
  );
  const perGroup = new Map<string, number>();
  const out: Ranked[] = [];
  for (const s of scored) {
    if (out.length >= cfg.total) break;
    const used = perGroup.get(s.c.group) ?? 0;
    if (used >= cfg.perGroup) continue;
    perGroup.set(s.c.group, used + 1);
    out.push({ id: s.c.id, score: s.score, topFactors: s.topFactors });
  }
  return out;
}

/** 台本の1回分の発話（押してから離すまで）。 */
export interface ScriptedUtterance {
  /** 押している間に届く切れ目。 */
  readonly segments: readonly SpeechSegment[];
  /** 離したときに確定する文字起こし（聞き取れなければ null）。 */
  readonly final: SpeechSegment | null;
}

/**
 * 台本どおりに onSegment を呼ぶ音声認識（TV-01）。本物の witcore/speech が公開されるまで、
 * speech Worker と画面テストで使う（REAL-02）。
 */
export class ScriptedSpeechEngine implements SpeechEngine {
  private readonly queue: ScriptedUtterance[];
  private current: ScriptedUtterance | undefined;
  private disposed = false;
  /** 直前の stop() で音声のバッファを捨てたか（テスト用）。 */
  bufferCleared = true;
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
