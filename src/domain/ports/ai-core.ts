/**
 * 共通ライブラリ @withub-project/ai-core のポート（設計 8 の型を写したもの。TV-01）。
 * ai-core 1.0.0 が公開されたら、本物の型の再輸出に差し替える（TV-05）。
 * domain は型だけに依存し、実体（本物・フェイク）は引数で受け取る。
 */

// ---- ai-core/speech ----

export interface SpeechInitOptions {
  readonly lang: 'ja-JP';
  /** 認識の補正に使う語（プレイヤー名・読み・役職名）。 */
  readonly hints?: readonly string[];
  /** メモリの少ない端末（端末内認識に限る）。 */
  readonly lowMemory?: boolean;
}

export interface SpeechInitResult {
  readonly mode: 'native-local' | 'whisper';
  readonly modelVersion: string;
}

export interface SpeechSegment {
  readonly text: string;
  /** 認識の信頼度（0〜1）。 */
  readonly confidence: number;
  readonly startMs: number;
  readonly endMs: number;
}

export interface SpeechEngine {
  /** 端末の対応を調べ、使う方式（端末内認識か小型 Whisper）を決める。 */
  init(opts: SpeechInitOptions): Promise<SpeechInitResult>;
  /** ボタンを押したときに呼ぶ。切れ目ごとに onSegment が呼ばれる。 */
  start(onSegment: (s: SpeechSegment) => void): void;
  /** ボタンを離したときに呼ぶ。音声のバッファはこの中で破棄される。 */
  stop(): Promise<SpeechSegment | null>;
  dispose(): void;
}

// ---- ai-core/embed ----

export type EmbedTier = 'standard' | 'light';

export interface EmbedderInitResult {
  readonly modelVersion: string;
  readonly dim: number;
}

export interface Embedder {
  init(opts: { readonly tier: EmbedTier }): Promise<EmbedderInitResult>;
  embed(texts: readonly string[]): Promise<Float32Array[]>;
  /** コサイン類似度。 */
  similarity(a: Float32Array, b: Float32Array): number;
}

// ---- ai-core/scoring ----

export interface ScoringConfig<F extends string> {
  /** 要素ごとの重み（アプリが渡す）。 */
  readonly weights: Readonly<Record<F, number>>;
  /** 型ごとに上位を選ぶときのキー（例: 'type'）。 */
  readonly groupBy: string;
  /** 1つの型から選ぶ数と、全体の数（例: 各1件、合計3件）。 */
  readonly perGroup: number;
  readonly total: number;
}

export interface Candidate<F extends string> {
  readonly id: string;
  readonly group: string;
  readonly features: Readonly<Record<F, number>>;
}

export interface Ranked {
  readonly id: string;
  readonly score: number;
  /** 点数への寄与が大きかった要素（理由タグの元）。 */
  readonly topFactors: string[];
}

export type RankFn = <F extends string>(
  cands: readonly Candidate<F>[],
  cfg: ScoringConfig<F>,
  seed?: number,
) => Ranked[];
