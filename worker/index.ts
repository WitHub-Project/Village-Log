import { securityHeaders } from '../scripts/vite/headers';
import { pipeParts, SPLIT_INDEX_PATH, type SplitIndex } from './split';

/**
 * village-log.withub.jp の Worker（ADR 0018。寄り添いノートと同じ方法）。
 * 画面と配信データは静的アセットをそのまま返す（ヘッダーは _headers が付ける）。Worker が動くのは /models/* だけで、
 * 分けて置いたモデルを元の URL で1つのファイルとして返す。利用者のデータはここを通らない。
 */
interface Env {
  readonly ASSETS: { fetch(input: Request | URL): Promise<Response> };
}
interface Context {
  waitUntil(p: Promise<unknown>): void;
}
/** 長さの決まったストリーム（Workers だけにある。応答に Content-Length が付く）。 */
declare const FixedLengthStream: new (length: number) => TransformStream<Uint8Array, Uint8Array>;

let index: Promise<SplitIndex> | undefined;

function splitIndex(env: Env, origin: string): Promise<SplitIndex> {
  index ??= env.ASSETS.fetch(new URL(SPLIT_INDEX_PATH, origin)).then((res) => {
    if (!res.ok) throw new Error(`${SPLIT_INDEX_PATH} を読めない（${res.status}）`);
    return res.json() as Promise<SplitIndex>;
  });
  // 読めなかったら、次のリクエストで読み直す
  index.catch(() => (index = undefined));
  return index;
}

/** 名前に中身のハッシュが入るので、取れたものは変わらない。 */
const IMMUTABLE = 'public, max-age=31536000, immutable';

function respond(body: BodyInit | null, res: { status?: number; headers?: HeadersInit }): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(securityHeaders())) headers.set(k, v);
  return new Response(body, { status: res.status ?? 200, headers });
}

export default {
  async fetch(request: Request, env: Env, ctx: Context): Promise<Response> {
    const url = new URL(request.url);
    const entry =
      request.method === 'GET' || request.method === 'HEAD'
        ? (await splitIndex(env, url.origin))[url.pathname]
        : undefined;
    if (!entry) {
      const res = await env.ASSETS.fetch(request);
      const headers = new Headers(res.headers);
      if (res.ok) headers.set('Cache-Control', IMMUTABLE);
      return respond(res.body, { status: res.status, headers });
    }
    const headers = {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(entry.size),
      'Cache-Control': IMMUTABLE,
    };
    if (request.method === 'HEAD') return respond(null, { headers });
    const { readable, writable } = new FixedLengthStream(entry.size);
    ctx.waitUntil(
      pipeParts(entry, (part) => env.ASSETS.fetch(new URL(part, url.origin)), writable).catch((e: unknown) =>
        console.error(e),
      ),
    );
    return respond(readable, { headers });
  },
};
