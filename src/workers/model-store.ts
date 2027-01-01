import type { ModelFile } from '@withub-project/witcore/speech';
import { MODEL_CACHE, modelKey } from './model-cache';

/**
 * モデルの取得と端末への保存（REAL-11。ADR 0018）。アプリと同じサイトから読み、Cache Storage に置く。
 * 使う前に必ず SHA-256 を確かめ、合わなければ消して取り直せるようにする（設計 11.4）。
 */
export interface ModelStoreDeps {
  readonly fetch: (url: string) => Promise<Response>;
  readonly caches: Pick<CacheStorage, 'open'>;
}

export type OnProgress = (loaded: number, total: number) => void;

export class ModelStore {
  constructor(
    private readonly origin: string,
    private readonly files: readonly ModelFile[],
    /** 置く場所。一覧にないものは消すので、一覧ごとに分ける。 */
    private readonly cacheName: string = MODEL_CACHE,
    private readonly deps: ModelStoreDeps = {
      // ブラウザの HTTP キャッシュにも同じものを二重に置かない
      fetch: (url) => fetch(url, { cache: 'no-store' }),
      caches: globalThis.caches,
    },
  ) {}

  url(f: ModelFile): string {
    return `${this.origin}${modelKey(f)}`;
  }

  /** まだ端末にないもの。 */
  async missing(): Promise<ModelFile[]> {
    const cache = await this.deps.caches.open(this.cacheName);
    const hits = await Promise.all(this.files.map((f) => cache.match(this.url(f))));
    return this.files.filter((_, i) => !hits[i]);
  }

  /** ないものだけを取る。途中で失敗しても、終わったファイルは残る（次は続きから）。 */
  async download(onProgress: OnProgress): Promise<void> {
    const cache = await this.deps.caches.open(this.cacheName);
    const missing = await this.missing();
    const total = missing.reduce((n, f) => n + f.size, 0);
    let loaded = 0;
    for (const f of missing) {
      const res = await this.deps.fetch(this.url(f)).catch(() => undefined);
      // 前の版のアプリは、もう配っていないモデルを取りに来る。やり直しても取れない（ADR 0043）
      if (res?.status === 404)
        throw new Error(
          'モデルが見つかりませんでした（404）。アプリが新しくなっていることがあります。開いているアプリの画面をすべて閉じて、開き直してください',
        );
      if (!res?.ok || !res.body)
        throw new Error(
          `モデルを取得できませんでした（${res ? res.status : '通信できません'}）。もう一度お試しください`,
        );
      const counted = res.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, c) {
            loaded += chunk.byteLength;
            onProgress(loaded, total);
            c.enqueue(chunk);
          },
        }),
      );
      try {
        await cache.put(this.url(f), new Response(counted));
      } catch (e) {
        throw new Error(
          e instanceof DOMException && e.name === 'QuotaExceededError'
            ? '端末の空き容量が足りないため、モデルを保存できません'
            : 'モデルの取得が途中で切れました。もう一度お試しください',
          { cause: e },
        );
      }
    }
    await this.prune();
  }

  /** 使わなくなった版のモデルを消す。 */
  async prune(): Promise<void> {
    const cache = await this.deps.caches.open(this.cacheName);
    const keep = new Set(this.files.map((f) => this.url(f)));
    for (const req of await cache.keys()) if (!keep.has(req.url)) await cache.delete(req);
  }

  /** 中身を読む。ハッシュが合わなければ消して失敗にする。 */
  async read(f: ModelFile): Promise<Uint8Array<ArrayBuffer>> {
    const cache = await this.deps.caches.open(this.cacheName);
    const res = await cache.match(this.url(f));
    if (!res) throw new Error('モデルがまだ端末にありません');
    const bytes = await res.arrayBuffer();
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    if (Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('') !== f.sha256) {
      await cache.delete(this.url(f));
      throw new Error('モデルの中身が正しくないため消しました。もう一度お試しください');
    }
    return new Uint8Array(bytes);
  }
}
