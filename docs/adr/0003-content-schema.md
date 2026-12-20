# ADR 0003: 配信データの型とスキーマ

- 状態: 採用（2026-12-21）
- タスク: CNT-01

## 背景

定型文・セリフ・ルール・レギュレーションは版付きの JSON として配信し、アプリの更新なしに差し替える（設計 1.1-6）。domain は外部パッケージを読めないので、型を domain に、実行時の検査を app に置く必要がある。

## 決定

- 型は `src/domain/content/types.ts`、Valibot 1.6.0 のスキーマは `src/app/content/schema.ts` に置く
- スキーマの出力の型と domain の型が一致することを `expectTypeOf(...).toEqualTypeOf(...)` で確かめる（readonly だけは外して比べる）。どちらかだけを変えると `pnpm typecheck` が失敗する
- どのファイルにも `kind`・`schemaVersion`（いまは 1）・`contentVersion`（1.2.3 の形）・`draft` を持たせる
- 省略できる項目は `v.exactOptional`（`exactOptionalPropertyTypes` に合わせ、`undefined` を明示的に入れられないようにする）
- 日本語の値とコード名の対応（PLAN 付録A）は `src/domain/content/names.ts` の `JA` の一か所にまとめ、変換（content:build）と表示（`jaOf`）が同じ表を見る
- CPU のセリフはセット単位（セット ID → 性格×性別の文）で持ち、使える役職は `trueRoles`・`actingAs`・`fakeOnly`・`notActingAs` に構造化する（付録B.2）
- アドバイスの「使わない条件」は `requireSelfRole`・`excludeSelfRoles`・`hideIfUnfilled` に構造化する（付録B.1）

## 理由

- Valibot は木を揺すって使う関数だけが残るので、画面の初回読み込みに足す量が小さい（PLAN §3.2）
- 型を二重に書くことになるが、domain が外部パッケージに依存しない約束（CLAUDE.md）を守れ、ずれは型検査で機械的に見つかる

## 影響

- 新しい項目を足すときは、型・スキーマ・`app/content/fixtures.ts` の3か所を直す
