/**
 * 共通ライブラリ @withub-project/witcore のポート（設計 8）。型は witcore のものをそのまま使う。
 * domain は型だけに依存し、実体（本物・フェイク）は引数で受け取る。
 * 音声認識だけは、witcore の部品をアプリで組み合わせる（ADR 0042）ので、方式の名前を足す。
 */
import type {
  SpeechEngine as WitcoreSpeechEngine,
  SpeechInitOptions,
  SpeechInitResult as WitcoreSpeechInitResult,
} from '@withub-project/witcore/speech';

export interface SpeechInitResult {
  readonly mode: WitcoreSpeechInitResult['mode'] | 'chibi-asr-v2';
  readonly modelVersion: string;
}
export interface SpeechEngine extends Omit<WitcoreSpeechEngine, 'init'> {
  init(opts: SpeechInitOptions): Promise<SpeechInitResult>;
}
export type { SpeechInitOptions, SpeechSegment } from '@withub-project/witcore/speech';
export type { Embedder, EmbedderInitResult, EmbedTier } from '@withub-project/witcore/embed';
export type { Candidate, Ranked, RankFn, ScoringConfig } from '@withub-project/witcore/scoring';
