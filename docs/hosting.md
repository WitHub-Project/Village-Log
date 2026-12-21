# 配信の設定（TV-03）

本番の配信は、`vite preview` と同じヘッダーを付ける（`scripts/vite/headers.ts` が正本。`tests/e2e/headers.spec.ts` が確かめる）。

## アプリの配信元に付けるヘッダー

| ヘッダー | 値 | 理由 |
|---|---|---|
| `Content-Security-Policy` | `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self' <モデルの配信元> https://www.google-analytics.com; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; media-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'` | 通信先を自サイトとモデルの配信元に限る。例外は Google アナリティクスの送り先だけで、スクリプトは読まない（設計 11.4・ADR-0015）。WebAssembly（推論）は `wasm-unsafe-eval` |
| `Cross-Origin-Opener-Policy` | `same-origin` | crossOriginIsolated にする（SharedArrayBuffer を音声・推論の Worker で使う） |
| `Cross-Origin-Embedder-Policy` | `require-corp` | 同上 |
| `Cross-Origin-Resource-Policy` | `same-origin` | 自サイトのファイルを他のサイトに読み込ませない |
| `Permissions-Policy` | `microphone=(self), camera=(), geolocation=()` | マイクは自サイトだけ |
| `Referrer-Policy` | `no-referrer` | 端末の外へ情報を出さない |
| `X-Content-Type-Options` | `nosniff` | |

モデルの配信元は、ビルドのときに環境変数 `VITE_MODEL_ORIGIN`（例: `https://models.example.com`）で渡すと `connect-src` に入る。

## モデルの配信元（witcore）に要るもの

アプリは `Cross-Origin-Embedder-Policy: require-corp` なので、別のオリジンから読むモデルは次のどちらかがないと読み込めない。

- **CORS で読む（推奨）**: `fetch(url, { mode: 'cors' })` で読み、配信元が `Access-Control-Allow-Origin: <アプリのオリジン>`（または `*`）を返す。`Range` で分けて読むなら `Access-Control-Allow-Headers: Range` と `Access-Control-Expose-Headers: Content-Length, Content-Range, ETag` も
- **CORS なしで読む**: 配信元が `Cross-Origin-Resource-Policy: cross-origin` を返す

どちらの場合も、モデルはハッシュを確かめてから使う（設計 11.4。witcore への要望は `docs/witcore-requests.md`）。キャッシュのため `Cache-Control: public, max-age=31536000, immutable` と、版ごとに違う URL にする。

## 開発サーバー

`pnpm dev` / `pnpm dev:https` は COOP/COEP などを付けるが、CSP は付けない（Vite が差し込むスクリプトがあるため）。CSP を含めて確かめるときは `pnpm build && pnpm preview`。

## 本番の配信先（REL-01。DEC-04: Cloudflare Pages）

> 2026-12-21 追記: 配信は Cloudflare Workers の Static Assets（`wrangler.jsonc`。village-log.withub.jp、main への push で Workers Builds がデプロイ）。Static Assets も `dist/_headers` を同じ書式で読むので、下の内容はそのまま使える。ハッシュルーターなので、見つからない道の振り分け（not_found_handling）は要らない。

ビルドで `dist/_headers` を書く（`scripts/vite/headers.ts` の `pagesHeadersFile`。preview と同じヘッダー）。Cloudflare Pages はこのファイルを読んで、すべての道に上のヘッダーを付ける。あわせて:

- `/sw.js` と `/content/manifest.json` は `Cache-Control: no-cache`（更新を確かめられるように）
- `/assets/*` は中身のハッシュ付きの名前なので `max-age=31536000, immutable`

`tests/e2e/headers.spec.ts` が、preview の応答ヘッダーと `dist/_headers` が同じであることを確かめる。

COOP/COEP（DEC-14）は、TV-06 でシングルスレッドの推論が予算内と分かるまでは付けておく（付けていて困るのは、別のオリジンの画像などを CORP なしで読めないことだけで、いまは読んでいない）。

## 配信済みの URL で確かめる（REL-05）

`pnpm e2e:remote [テストのパス]` は、手元のサーバーを立てずに `E2E_BASE_URL`（なければ本番 https://village-log.withub.jp）に対して画面テストを走らせる（既定は Chromium だけ）。`tests/e2e/headers.spec.ts` は、配信先では `_headers` を読めないので `securityHeaders()` と同じヘッダーが付いているかを確かめ、CSP 違反がないことも見る。

2026-12-21 の時点で、本番のページには Cloudflare の Web Analytics のビーコンが差し込まれ、CSP で止まっている。Cloudflare の管理画面で Web Analytics（RUM）の自動設定を切ること（PLAN §9）。
