import * as v from 'valibot';
import type { AdvicesContent, ContentKind } from '@domain/content';
import type { Embedder, EmbedTier } from '@domain/ports/witcore';
import { cachedEmbeddings, ContentLoadError, latestContent, loadContent, type ContentLoader } from '@storage/content';
import { getSetting, putSetting, type ContentRecord, type VillageLogDb } from '@storage/schema';
import { CONTENT_KINDS } from '@domain/content';
import { ManifestSchema, parseContent } from './schema';

/**
 * app/content（APP-01。設計 3、仕様 3.3）。起動時に配信データを読み込んで検査し、有効にする。
 * 使っている版を settings に記録し、更新を確かめる。埋め込みモデルは先に読み込み、
 * 読み込みが終わるまでは規則ベースの分類で動く。
 */
export const CONTENT_VERSIONS_KEY = 'contentVersions';

export type ContentVersions = Partial<Record<ContentKind, string>>;

/** storage の読み込みに渡す検査（app のスキーマ）。 */
export function validateContent(
  kind: ContentKind | 'manifest',
  data: unknown,
): { ok: true } | { ok: false; message: string } {
  if (kind === 'manifest') {
    const r = v.safeParse(ManifestSchema, data);
    return r.success ? { ok: true } : { ok: false, message: r.issues.map((i) => i.message).join('; ') };
  }
  const r = parseContent(kind, data);
  return r.ok ? { ok: true } : { ok: false, message: r.issues.map((i) => `${i.path}: ${i.message}`).join('; ') };
}

export interface ContentBootOptions {
  readonly db: VillageLogDb;
  /** content/ からの道でファイルの文字列を返す（fetch）。 */
  readonly fetchText: (path: string) => Promise<string>;
  /** アプリに埋め込んだ manifest の SHA-256。 */
  readonly manifestSha256?: string;
}

export interface ContentBoot {
  readonly records: readonly ContentRecord[];
  readonly versions: ContentVersions;
  /** 読み込みに失敗し、前に保存した版で動いているか（オフラインなど）。 */
  readonly fromCache: boolean;
  /** 失敗したときの理由。 */
  readonly error?: string;
}

const versionsOf = (records: readonly ContentRecord[]): ContentVersions =>
  Object.fromEntries(records.map((r) => [r.kind, r.version]));

/** 起動時の読み込み。失敗したら保存済みの版で動き、それもなければ例外。 */
export async function bootContent(opts: ContentBootOptions): Promise<ContentBoot> {
  const loader: ContentLoader = {
    fetchText: opts.fetchText,
    validate: validateContent,
    ...(opts.manifestSha256 !== undefined ? { manifestSha256: opts.manifestSha256 } : {}),
  };
  try {
    const records = await loadContent(opts.db, loader);
    const versions = versionsOf(records);
    await putSetting(opts.db, CONTENT_VERSIONS_KEY, versions);
    return { records, versions, fromCache: false };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    const cached = (await Promise.all(CONTENT_KINDS.map((k) => latestContent(opts.db, k)))).filter(
      (r): r is ContentRecord => r !== undefined,
    );
    if (cached.length === 0) throw e instanceof ContentLoadError ? e : new ContentLoadError(error);
    const versions = versionsOf(cached);
    await putSetting(opts.db, CONTENT_VERSIONS_KEY, versions);
    return { records: cached, versions, fromCache: true, error };
  }
}

export interface ContentUpdate {
  readonly kind: ContentKind;
  readonly from?: string;
  readonly to: string;
}

/** 配信元の manifest と、記録した版を比べる（取れなければ空）。 */
export async function checkContentUpdate(
  db: VillageLogDb,
  fetchText: (path: string) => Promise<string>,
): Promise<ContentUpdate[]> {
  let data: unknown;
  try {
    data = JSON.parse(await fetchText('manifest.json'));
  } catch {
    return [];
  }
  const r = v.safeParse(ManifestSchema, data);
  if (!r.success) return [];
  const using = await getSetting<ContentVersions>(db, CONTENT_VERSIONS_KEY, {});
  return r.output.files
    .filter((f) => using[f.kind] !== f.contentVersion)
    .map((f) => ({ kind: f.kind, ...(using[f.kind] !== undefined ? { from: using[f.kind] } : {}), to: f.contentVersion }));
}

// ---- 埋め込みモデルの事前読み込み ----

export type ModelState = 'loading' | 'ready' | 'failed';

export interface ModelStatus {
  readonly state: ModelState;
  /** 進み具合（0〜1。モデルの読み込みで半分、想定場面の埋め込みで残り）。 */
  readonly progress: number;
  readonly modelVersion?: string;
  readonly error?: string;
}

export interface ModelPreload {
  status(): ModelStatus;
  /** 発言の分類に使う方法（読み込み中と失敗のときは規則ベース）。 */
  classifier(): 'rules' | 'embedding';
  /** 読み込みが終わったら true、失敗したら false。 */
  readonly ready: Promise<boolean>;
  /** 状況ごとの想定場面の埋め込み（読み込みが終わるまでは空）。 */
  scenes(): ReadonlyMap<string, readonly Float32Array[]>;
}

export interface PreloadOptions {
  readonly db: VillageLogDb;
  readonly embedder: Embedder;
  readonly tier: EmbedTier;
  /** 想定場面を埋め込む advices の記録（なければモデルだけ読む）。 */
  readonly advices?: ContentRecord;
  readonly onStatus?: (s: ModelStatus) => void;
}

/** 埋め込みモデルを読み込み、アドバイスの想定場面の埋め込みを作り置く（保存して使い回す）。 */
export function preloadEmbedder(opts: PreloadOptions): ModelPreload {
  let status: ModelStatus = { state: 'loading', progress: 0 };
  const scenes = new Map<string, readonly Float32Array[]>();
  const set = (s: ModelStatus) => {
    status = s;
    opts.onStatus?.(s);
  };
  set(status);
  const ready = (async () => {
    try {
      const init = await opts.embedder.init({ tier: opts.tier });
      set({ state: 'loading', progress: 0.5, modelVersion: init.modelVersion });
      if (opts.advices) {
        const content = opts.advices.data as AdvicesContent;
        const texts = content.situations.flatMap((s) => s.scenes);
        const vectors = await cachedEmbeddings(opts.db, 'advices', opts.advices.version, init.modelVersion, () =>
          opts.embedder.embed(texts),
        );
        let i = 0;
        for (const s of content.situations) {
          scenes.set(s.id, vectors.slice(i, i + s.scenes.length));
          i += s.scenes.length;
        }
      }
      set({ state: 'ready', progress: 1, modelVersion: init.modelVersion });
      return true;
    } catch (e) {
      set({ state: 'failed', progress: status.progress, error: e instanceof Error ? e.message : String(e) });
      return false;
    }
  })();
  return {
    status: () => status,
    classifier: () => (status.state === 'ready' ? 'embedding' : 'rules'),
    ready,
    scenes: () => scenes,
  };
}
