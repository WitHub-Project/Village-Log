# ADR-0001: 技術スタック

- 状態: 採用
- 日付: 2026-12-21
- 関係するタスク: BASE-02〜BASE-10（PLAN §3）

## 背景

設計 1.2 は TypeScript・Preact＋Signals・Vite＋vite-plugin-pwa・Comlink・Dexie・Vitest・Playwright を決めているが、暗号、乱数、データの検証、Excel の変換、層の検査、CI、配信は決めていない。版の固定の方針（仕様 3.4）もアプリの依存すべてにそろえる必要がある。

## 決定

PLAN §3.2 の一覧の版で、すべて完全に固定する（`.npmrc` の `save-exact=true`）。主なものは次のとおり。

| 分野 | 採用 |
| --- | --- |
| 言語・実行環境 | TypeScript 6.0.3（strict・noUncheckedIndexedAccess・exactOptionalPropertyTypes）、Node.js 24、pnpm 12.30.1 |
| 画面とビルド | Preact 11.3.0＋@preact/signals 2.12.0、wouter-preact（ハッシュ）、Vite 8.4.4＋@preact/preset-vite 2.10.6 |
| 実行時のライブラリ | Comlink 4.4.2、Dexie 4.4.7、Valibot 1.6.0、pure-rand 8.4.2 |
| 開発時のライブラリ | read-excel-file 9.3.30、tsx、sharp |
| テスト | Vitest 5.1.2（unit と browser の2プロジェクト）、fast-check 5.0.1、fake-indexeddb 6.2.9、Playwright 1.66.1、@axe-core/playwright 4.14.1、tinybench |
| lint・サイズ | ESLint 10.17.0＋typescript-eslint 8.76.0＋eslint-plugin-boundaries 7.4.5、Prettier 3.10.3、size-limit 14.3.0 |
| 暗号 | 外部ライブラリを入れず Web Crypto（AES-GCM 256bit・SHA-256） |

## 理由

- **TypeScript 6.0.3（7 系ではない）:** 型つき lint に使う typescript-eslint 8.76.0 の対応範囲が `>=4.8.4 <6.1.0` のため。typescript-eslint が 7 系に対応したら移る（OPS-01 で追う）
- **Preact 11:** BASE-03 で @preact/preset-vite 2.10.6 との組み合わせを確かめ、問題がなかったので 10 系に戻さない
- **暗号に Web Crypto:** 対象のブラウザ・Worker・Node 24 のすべてで使え、バンドルが増えない（画面の JS は150KBまで）。crypto-js（保守終了）、libsodium.js（大きい）、@noble/ciphers（不要）は採らない
- **pure-rand:** 求められているのは再現性で、暗号論的な乱数は再現できないため。シードだけ `crypto.getRandomValues` で作る
- **read-excel-file:** SheetJS の npm 版は更新が止まり既知の脆弱性があり、ExcelJS は更新がない
- **eslint-plugin-boundaries と no-restricted-imports:** 層どうしの向きは boundaries で、外部パッケージの制限（domain は外部に依存しない、storage は dexie だけ、ui は preact 系だけ）は typescript-eslint の no-restricted-imports で検査する。boundaries 7 の外部モジュールの方針は相対 import と同じようには効かなかったため（BASE-05 で確認）

## 影響

- 依存の版を上げるときは、OPS-01 の Dependabot の PR で上げ、`pnpm verify` と画面テストを通す
- fast-check 5 は `fc.assert` が常に Promise を返すので、性質テストは必ず `await` する（CLAUDE.md）
