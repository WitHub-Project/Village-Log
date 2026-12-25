# Village Log — エージェント向けの説明

人狼ゲームの「ソロプレイ」と「リアル支援・攻略」のブラウザアプリ（PWA）。仕様は `docs/source/spec.md`、設計は `docs/source/design.md`、実装の順番と完了条件は `docs/PLAN.md` が正。

## 次のタスクの選び方（PLAN §0.1 の要約）

1. `pnpm plan:next` で着手できるタスクを出す（依存がすべて `[x]` の未完了タスク。マイルストーン → ★ → ID の順）
2. 👤（人の作業）と 🔗（別リポジトリの作業）には着手しない。待っているものは PLAN §9 に1行書く
3. 終わったら完了条件のコマンドと `pnpm verify` を通し、`pnpm plan:done <ID>` で印を付ける
4. 設計判断は `docs/adr/` に1件書く。仕様・設計と違う作りにしたら PLAN §5 に追記する

## 完了の定義

- `pnpm verify`（plan:check → lint → typecheck → 単体テストと網羅率 → ブラウザテスト → build → size）が通る
- domain の関数には単体テストがあり、domain の行の網羅率90%以上
- 依存の向き ui → app → domain を崩さない（`pnpm lint` が検査する）

## してはいけないこと

- domain でブラウザ API（`window`・`document`・`indexedDB`・`crypto`・`navigator` など）、`Math.random`、`Date.now`、`new Date()` を使う。乱数は `Rng`、時刻は引数で受け取る
- domain から外部パッケージを読み込む（witcore は `import type` だけ）
- 文を生成する。CPU のセリフとアドバイスは配信データの定型文から選ぶだけ
- 音声・ログ・推理結果を端末の外へ送る。外部の解析ツールを入れる（例外は Google アナリティクスだけ。`src/app/shared/analytics.ts` から画面の種類だけを送り、Google のスクリプトは読み込まない。ADR-0015）。お問い合わせは、利用者が「送信する」を押したときに、フォームに書いたものだけを送る（`src/app/site/contact.ts`。ADR 0033）
- 端末に保存するもの・外へ送るものを、`src/ui/screens/site-text.ts`（プライバシーポリシーと外部送信について）を直さずに変える
- 依存の版を `^` `~` で書く（`.npmrc` の `save-exact=true` を崩さない）
- `content/*.json` を手で編集する（`content-src/*.xlsx` から `pnpm content:build` で作る）

## よく使うコマンド

| コマンド | 内容 |
| --- | --- |
| `pnpm dev` / `pnpm dev:https` | 開発サーバー（実機は HTTPS。`docs/dev/device-testing.md`） |
| `pnpm test [パス]` | 単体テスト（Node） |
| `pnpm test:browser [パス]` | ブラウザのテスト（`*.browser.test.ts`。Chromium・WebKit・Firefox） |
| `pnpm e2e [--project chromium]` | 画面テスト（Playwright） |
| `pnpm e2e:real` | 本物の音声認識と CPU の声での画面テスト（本番と同じ Worker で配る。CI では走らない。ADR 0018） |
| `pnpm models:fetch` / `pnpm build:site` | 音声認識と CPU の声のモデルを取る（約172MB）／本番に置く形を `.stage` に作る（`docs/hosting.md`） |
| `pnpm lint` / `pnpm lint:selftest` | lint と、層の検査の自己テスト |
| `pnpm verify` | 完了の定義の一式 |
| `pnpm content:build` / `pnpm content:check [--release]` | 配信データを xlsx から作る／最新か確かめる |
| `pnpm bench:inference` / `pnpm bench:cpu` | 推理と CPU の見立ての時間（基準値は `docs/perf/baseline.json`） |
| `pnpm situations:coverage [--category 疑い,庇い] [--assert]` | CPU セリフの状況判定の登録漏れ |
| `pnpm selfplay --games 1000 --preset all --difficulty all` / `pnpm selfplay:read` | CPU 同士の自動対戦／1ゲームの会話を読む。CPU の振る舞いを変えたら前後を比べる（`docs/dev/nightly-selfplay.md`） |
| `pnpm replay:update` | 再現テストの正解ファイル（`tests/replay/*.json`）を作り直す。版を上げたときだけ |
| `pnpm plan:next` / `pnpm plan:check` / `pnpm plan:done <ID>` | 計画の操作 |

## 書き方の約束

- テストは対象の隣に `*.test.ts`（Node）か `*.browser.test.ts`（実ブラウザ）として置く
- fast-check 5 は `import * as fc from 'fast-check'`。`fc.assert` は常に Promise を返すので必ず `await` し、性質の関数は `{ ... }` のブロックで書く（値を返すと非同期の性質として扱われる）。`fc.sample` も Promise を返す
- 層の別名は `@domain/*` `@app/*` `@storage/*` `@workers/*` `@ui/*`
- コミットは `type(タスクID): 要約`（例: `feat(DOM-01): 基本の型を作る`）
