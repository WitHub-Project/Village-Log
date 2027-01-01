# 配信の設定（TV-03）

本番の配信は、`vite preview` と同じヘッダーを付ける（`scripts/vite/headers.ts` が正本。`tests/e2e/headers.spec.ts` が確かめる）。

## アプリの配信元に付けるヘッダー

| ヘッダー | 値 | 理由 |
|---|---|---|
| `Content-Security-Policy` | `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self' https://www.google-analytics.com https://script.google.com https://script.googleusercontent.com; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; media-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'` | 通信先を自サイトに限る（モデルも自サイトから配る）。例外は Google アナリティクスの送り先（設計 11.4・ADR-0015）と、お問い合わせの受付先（ADR 0033）だけで、どちらもスクリプトは読まない。WebAssembly（推論）は `wasm-unsafe-eval` |
| `Cross-Origin-Opener-Policy` | `same-origin` | crossOriginIsolated にする（SharedArrayBuffer を音声・推論の Worker で使う） |
| `Cross-Origin-Embedder-Policy` | `require-corp` | 同上 |
| `Cross-Origin-Resource-Policy` | `same-origin` | 自サイトのファイルを他のサイトに読み込ませない |
| `Permissions-Policy` | `microphone=(self), camera=(), geolocation=()` | マイクは自サイトだけ |
| `Referrer-Policy` | `no-referrer` | 端末の外へ情報を出さない |
| `X-Content-Type-Options` | `nosniff` | |

## 音声認識と CPU の声のモデル（DEC-03・ADR 0018・0038・0042）

モデル（音声認識の2ファイル、約31MB と、CPU の声の3ファイル、約10MB）は、アプリと同じサイトの `/models/` から配る（寄り添いノートと同じ方法）。別のオリジンを使わないので、CORS も CSP の追加も要らない。

1. main に push すると、Workers Builds が `pnpm build` の後に `npx wrangler deploy` を動かす
2. `wrangler.jsonc` の `build.command`（`pnpm build:site`）が、モデルを取り（`.cache/models`）、音声入力ありでビルドし、`.stage` に置く。25 MiB 以上のものは 20 MiB ごとに分け、一覧を `_split-index.json` に書く
3. Worker（`worker/index.ts`）が `/models/*` への GET に、分けたものをつないで返す。ヘッダーは上の表と同じで、`Cache-Control: public, max-age=31536000, immutable`（道に中身のハッシュが入るので変わらない）

どの版のモデルを使うかは witcore が決める。アプリは使う前に SHA-256 を確かめる。

| 確かめること | コマンド |
|---|---|
| 置く形とデプロイの試し実行（何も変えない） | `pnpm exec wrangler deploy --dry-run` |
| 本番と同じ Worker で本物の音声認識と CPU の声 | `pnpm e2e:real` |
| 実機で音声入力を試す | `pnpm models:fetch` の後に `pnpm dev:https`（`docs/dev/device-testing.md`） |

## 開発サーバー

`pnpm dev` / `pnpm dev:https` は COOP/COEP などを付けるが、CSP は付けない（Vite が差し込むスクリプトがあるため）。CSP を含めて確かめるときは `pnpm build && pnpm preview`。

## 本番の配信先（REL-01。DEC-04: Cloudflare Pages）

> 2026-12-21 追記: 配信は Cloudflare Workers の Static Assets（`wrangler.jsonc`。village-log.withub.jp、main への push で Workers Builds がデプロイ）。Static Assets も `dist/_headers` を同じ書式で読むので、下の内容はそのまま使える。ゲームの画面は `/#/…` で開き、読み物のページは `guide.html` のようなファイルがあるので（ADR 0036）、見つからない道の振り分け（not_found_handling）は要らない。

ビルドで `dist/_headers` を書く（`scripts/vite/headers.ts` の `pagesHeadersFile`。preview と同じヘッダー）。Cloudflare Pages はこのファイルを読んで、すべての道に上のヘッダーを付ける。あわせて:

- `/sw.js` と `/content/manifest.json` は `Cache-Control: no-cache`（更新を確かめられるように）
- `/assets/*` は中身のハッシュ付きの名前なので `max-age=31536000, immutable`

置くのは最新の版のファイルだけで、前の版のモデルと wasm は 404 になる。前の版の画面は、開いた直後かホームにいるときに新しい版へ切り替わる（ADR 0043）。

`tests/e2e/headers.spec.ts` が、preview の応答ヘッダーと `dist/_headers` が同じであることを確かめる。

COOP/COEP（DEC-14）は、TV-06 でシングルスレッドの推論が予算内と分かるまでは付けておく（付けていて困るのは、別のオリジンの画像などを CORP なしで読めないことだけで、いまは読んでいない）。

## 配信済みの URL で確かめる（REL-05）

`pnpm e2e:remote [テストのパス]` は、手元のサーバーを立てずに `E2E_BASE_URL`（なければ本番 https://village-log.withub.jp）に対して画面テストを走らせる（既定は Chromium だけ）。`tests/e2e/headers.spec.ts` は、配信先では `_headers` を読めないので `securityHeaders()` と同じヘッダーが付いているかを確かめ、CSP 違反がないことも見る。

2026-12-21 の時点で、本番のページには Cloudflare の Web Analytics のビーコンが差し込まれ、CSP で止まっている。Cloudflare の管理画面で Web Analytics（RUM）の自動設定を切ること（PLAN §9）。
