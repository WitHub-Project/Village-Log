/**
 * 共通ライブラリ @withub-project/witcore のポート（設計 8）。型は witcore のものをそのまま使う。
 * domain は型だけに依存し、実体（本物・フェイク）は引数で受け取る。
 */
export type {
  SpeechEngine,
  SpeechInitOptions,
  SpeechInitResult,
  SpeechSegment,
} from '@withub-project/witcore/speech';
export type { Embedder, EmbedderInitResult, EmbedTier } from '@withub-project/witcore/embed';
export type { Candidate, Ranked, RankFn, ScoringConfig } from '@withub-project/witcore/scoring';
