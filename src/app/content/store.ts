import type { ContentKind, ContentOf } from '@domain/content/types';
import { appDb } from '../shell';
import { bootContent, type ContentBoot } from './boot';

/**
 * 画面が使う配信データ（起動時に1回だけ読む。失敗したら保存済みの版）。
 * 中身は bootContent が検証済みなので型を付けて返す。
 */
let booting: Promise<ContentBoot> | undefined;

async function fetchContentText(path: string): Promise<string> {
  const res = await fetch(`/content/${path}`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`content/${path}: ${res.status}`);
  return res.text();
}

export function appContent(): Promise<ContentBoot> {
  booting ??= appDb().then((db) => bootContent({ db, fetchText: fetchContentText }));
  booting.catch(() => {
    booting = undefined;
  });
  return booting;
}

export function contentOf<K extends ContentKind>(boot: ContentBoot, kind: K): ContentOf<K> {
  const r = boot.records.find((x) => x.kind === kind);
  if (!r) throw new Error(`配信データ ${kind} がない`);
  return r.data as ContentOf<K>;
}
