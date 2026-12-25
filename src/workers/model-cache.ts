import type { ModelFile } from '@withub-project/witcore/speech';

/** モデルを置く Cache Storage の名前（設定の「すべてのデータを消す」でも消す）。 */
export const MODEL_CACHE = 'village-log-models-v1';
/** CPU の声のモデルを置く名前（UX-25）。ModelStore は一覧にないものを消すので、音声認識のモデルとは分ける。 */
export const VOICE_CACHE = 'village-log-voices-v1';

/**
 * モデルを配る道（アプリと同じサイトの中。ADR 0018）。中身のハッシュを入れるので、中身が変われば必ず別の URL になり、
 * witcore の版だけが上がったときは取り直さない。
 */
export const modelKey = (f: Pick<ModelFile, 'sha256' | 'path'>): string =>
  `/models/${f.sha256.slice(0, 16)}/${f.path}`;
