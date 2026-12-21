/**
 * 大きなモデルを分けて置く（ADR 0018。寄り添いノートと同じ方法）。
 * Workers の静的アセットは1ファイル 25 MiB までなので、超えるもの（音声認識の encoder。約155MB）はビルドの後に
 * 分けて置き、Worker が元の URL への GET に、順につないで返す。つないだものは元とバイト単位で同じ
 * （アプリは使う前に SHA-256 を確かめる。src/workers/model-store.ts）。
 */

/** Workers の静的アセットの上限（1ファイル 25 MiB）。 */
export const ASSET_LIMIT = 25 * 1024 * 1024;
/** 分けるときの大きさ（上限まで余裕を持たせる）。 */
export const PART_SIZE = 20 * 1024 * 1024;
/** 分けたファイルの一覧を置く道。 */
export const SPLIT_INDEX_PATH = '/_split-index.json';

export interface SplitEntry {
  /** 元のファイルの大きさ（バイト）。 */
  readonly size: number;
  /** 分けたファイルの道（つなぐ順）。 */
  readonly parts: readonly string[];
}
/** 元のファイルの道 → 分けたもの。 */
export type SplitIndex = Readonly<Record<string, SplitEntry>>;

export const partName = (path: string, i: number): string => `${path}.part-${String(i).padStart(3, '0')}`;

/** size バイトを partSize ごとに分けたときの [開始, 終了) の並び。 */
export function partRanges(size: number, partSize = PART_SIZE): [number, number][] {
  if (!Number.isInteger(size) || size < 0 || !Number.isInteger(partSize) || partSize <= 0)
    throw new Error(`分ける大きさが正しくない（${size} / ${partSize}）`);
  const ranges: [number, number][] = [];
  for (let start = 0; start < size; start += partSize) ranges.push([start, Math.min(start + partSize, size)]);
  return ranges;
}

/** 分けたものを順に取って writable へ書く。1つでも取れなければ途中で切る（アプリは取り直しを求める）。 */
export async function pipeParts(
  entry: SplitEntry,
  fetchPart: (path: string) => Promise<Response>,
  writable: WritableStream<Uint8Array>,
): Promise<void> {
  try {
    for (const part of entry.parts) {
      const res = await fetchPart(part);
      if (!res.ok || !res.body) throw new Error(`${part} を取得できない（${res.status}）`);
      await res.body.pipeTo(writable, { preventClose: true });
    }
    await writable.close();
  } catch (e) {
    await writable.abort(e).catch(() => undefined);
    throw e;
  }
}
