import type { ContentKind, Manifest } from '@domain/content';
import type { ContentRecord, VillageLogDb } from './schema';

/**
 * 配信データの読み込み・検査・埋め込みのキャッシュ（STO-06。設計 9・11.3・11.4、PLAN §3.3(2)）。
 * manifest を読み、各ファイルを SHA-256 と大きさで検査し、スキーマで検証してから、まとめて content ストアに入れる。
 * どれか1つでも通らなければ何も入れない。新しい版は次のゲームから使う（進行中のゲームは始めたときの版のまま）。
 * スキーマの検証（Valibot）は app にあるので、関数で受け取る。
 */
export class ContentLoadError extends Error {
  override name = 'ContentLoadError';
}

export interface ContentLoader {
  /** content/ からの道でファイルの文字列を返す（fetch。テストでは差し替える）。 */
  fetchText(path: string): Promise<string>;
  /** スキーマの検証（app の parseContent・parseManifest）。 */
  validate(kind: ContentKind | 'manifest', data: unknown): { ok: true } | { ok: false; message: string };
  /** アプリに埋め込んだ manifest の SHA-256（初期版。合わなければ拒む）。省くと確かめない。 */
  readonly manifestSha256?: string;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const parseJson = (path: string, text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    throw new ContentLoadError(`${path} が JSON でない`);
  }
};

/** manifest と全ファイルを読み、検査してから content ストアに入れる。入れた（または既にあった）記録を返す。 */
export async function loadContent(db: VillageLogDb, loader: ContentLoader): Promise<ContentRecord[]> {
  const manifestText = await loader.fetchText('manifest.json');
  if (loader.manifestSha256 !== undefined && (await sha256Hex(manifestText)) !== loader.manifestSha256)
    throw new ContentLoadError('manifest.json のハッシュが合わない');
  const manifestData = parseJson('manifest.json', manifestText);
  const m = loader.validate('manifest', manifestData);
  if (!m.ok) throw new ContentLoadError(`manifest.json がスキーマに合わない: ${m.message}`);
  const manifest = manifestData as Manifest;

  const records: ContentRecord[] = [];
  for (const file of manifest.files) {
    const existing = await db.content.get([file.kind, file.contentVersion]);
    if (existing?.sha256 === file.sha256) {
      records.push(existing);
      continue;
    }
    const text = await loader.fetchText(file.path);
    const bytes = new TextEncoder().encode(text).byteLength;
    if (bytes !== file.bytes)
      throw new ContentLoadError(`${file.path} の大きさが合わない（${bytes} / ${file.bytes}）`);
    if ((await sha256Hex(text)) !== file.sha256)
      throw new ContentLoadError(`${file.path} のハッシュが合わない`);
    const data = parseJson(file.path, text);
    const r = loader.validate(file.kind, data);
    if (!r.ok) throw new ContentLoadError(`${file.path} がスキーマに合わない: ${r.message}`);
    records.push({ kind: file.kind, version: file.contentVersion, sha256: file.sha256, data });
  }
  await db.content.bulkPut(records);
  return records;
}

const compareVersion = (a: string, b: string) => {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
};

/** 新しいゲームで使う版（その種類のいちばん新しい版）。 */
export async function latestContent(db: VillageLogDb, kind: ContentKind): Promise<ContentRecord | undefined> {
  const all = await db.content.where('kind').equals(kind).toArray();
  return all.sort((a, b) => compareVersion(b.version, a.version))[0];
}

/** 進行中のゲームが始めたときの版。 */
export const contentAt = (db: VillageLogDb, kind: ContentKind, version: string) =>
  db.content.get([kind, version]);

/**
 * 想定場面などの埋め込みのキャッシュ。保存したものが同じモデルの版なら使い、違えば作り直して保存する。
 * （DEC-13 でビルド時の作り置きに替えるときは、compute が作り置きを読むようにする）
 */
export async function cachedEmbeddings(
  db: VillageLogDb,
  kind: ContentKind,
  version: string,
  model: string,
  compute: () => Promise<readonly Float32Array[]>,
): Promise<readonly Float32Array[]> {
  const record = await db.content.get([kind, version]);
  if (!record) throw new ContentLoadError(`${kind} ${version} が読み込まれていない`);
  if (record.embeddings?.model === model) return record.embeddings.vectors;
  const vectors = await compute();
  await db.content.update([kind, version], { embeddings: { model, vectors } });
  return vectors;
}
