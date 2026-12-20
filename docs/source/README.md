# 入力資料（docs/source ほか）

開発のもとにした資料の写しと、その出どころを記録する。取り込みは [PLAN.md](../PLAN.md) の BASE-01 で行った（2026-12-20）。

## どれが正か

| 資料 | 正 | リポジトリの写し | 扱い |
| --- | --- | --- | --- |
| 仕様書（何を作るか） | Claude Doc（下の表のURL） | `docs/source/spec.md` | rev 238 のスナップショット。直接は編集しない。仕様書が更新されたら「spec.md の作り方」で取り直す |
| 設計書（どう作るか） | `docs/source/design.docx` | `docs/source/design.md` | design.md は読むための変換結果。直接は編集しない。設計書が更新されたら docx を差し替えて変換し直す |
| CPUセリフライブラリ | `content-src/cpu-lines.v2.xlsx` | — | 今後の文の追加・修正・監修（監修者・承認日）はこの Excel に行い、CNT-02 の `pnpm content:build` で JSON にする |
| 発言アドバイス定型文ライブラリ | `content-src/advices.v1.xlsx` | — | 同上 |
| CPUキャラクター・ロゴ | `assets-src/` の画像 | — | 原本として加工せずに置く。アイコンや肖像の画像はビルドでここから作る |

資料どうしが食い違ったときは、実装の方法は設計書、要件は仕様書、文面と件数はライブラリ（Excel）を正とし、PLAN.md §5 で裁定する。

## 出どころ

元のファイルは利用者から受け取ったもので、2026-12-20 に Downloads フォルダから写した（中身は変えていない。SHA-256 は元のファイルと一致することを確かめた）。

| 資料 | リポジトリのファイル | 元のファイル・場所 | 版 | 大きさ |
| --- | --- | --- | --- | --- |
| 仕様書 | `docs/source/spec.md`（変換） | Claude Doc「人狼ゲームREALソロプレイ &リアルタイム支援・攻略アプリ」 https://claude.ai/artifact/RNXpL7ry9NVkNdhKk6PWuA （タブ「Tab 1」、ノード `3ba87816-bb07`） | rev 238（本文の日付 2026-12-18）。2026-12-20 に読んだ | — |
| 設計書 | `docs/source/design.docx` | `人狼ゲームREALソロプレイ &リアルタイム支援・攻略アプリ 設計書.docx` | 本文の日付 2026-12-20 | 24,479 B |
| 設計書（Markdown） | `docs/source/design.md`（変換） | `design.docx` を pandoc 3.12.1 で変換 | — | — |
| CPUセリフライブラリ | `content-src/cpu-lines.v2.xlsx` | `人狼ソロ CPUセリフライブラリ v2（男女別）.xlsx` | v2（男女別。行は v1・v2 混在）。1,480文＝300セット×4性格（一部は男女別） | 96,417 B |
| 発言アドバイス定型文ライブラリ | `content-src/advices.v1.xlsx` | `人狼 発言アドバイス定型文ライブラリ v1.xlsx` | v1。603文＝67状況×3型×3レベル | 60,233 B |
| CPUキャラクター（12名） | `assets-src/characters/cpu12.jpg` | `CPU12名キャラクター.JPG` | — | 1,224,834 B（2720×1530） |
| ロゴ（黒い絵柄） | `assets-src/brand/logo-black.png` | `logo-inverted.png` | — | 324,481 B（2048×2048、背景は透明。明るい背景に置く） |
| ロゴ（白い絵柄） | `assets-src/brand/logo-white.png` | `logo-optimized.png` | — | 311,053 B（2048×2048、背景は透明。暗い背景に置く） |

ロゴのファイル名は絵柄の色で付けた。元の名前とは対応が直感と逆なので注意（`logo-inverted.png` が黒い絵柄、`logo-optimized.png` が白い絵柄。画素を調べて確かめた）。

## SHA-256

元のファイルをそのまま写した6点の値。Markdown の2点は変換で作るものなので載せない（Git の改行変換 `core.autocrlf` で値が変わるため）。

```sha256sums
678206bf1abc24d0bf35b014046912fbd35ce53c7c742deca77bc973dae61215  docs/source/design.docx
b48a343166331d88737951766ce508d35dcba0137993744c90559b0712a218fe  content-src/cpu-lines.v2.xlsx
bc9cd8b02974c17573cd7f5ae434282fcdf3213ed57ac7a5c0f3d86952c60def  content-src/advices.v1.xlsx
1579080144718beefdd304fa445d6a2e7c621a7582a9840bc37c7bd033f4220b  assets-src/characters/cpu12.jpg
2eccfab3444fa40465c8a0d675e690212954d600e92ddc3e685afa86eaa7c020  assets-src/brand/logo-black.png
a949bcf969aeeb61f98597ac5970c7b360c9b4fcb28fe85f6ae4d3c45a09ecc5  assets-src/brand/logo-white.png
```

リポジトリのルートで確かめる（bash。Windows では Git Bash）:

```bash
tr -d '\r' < docs/source/README.md | awk '/^```sha256sums$/{f=1;next} /^```$/{f=0} f' | sha256sum -c
```

資料を差し替えたら、上の表と値を同じ変更で更新する。

## design.md の作り方

```bash
pandoc docs/source/design.docx -f docx -t gfm --wrap=none -o docs/source/design.md
```

設計書に画像はない。2026-12-20 は pandoc 3.12.1 で変換した。

## spec.md の作り方

1. Claude Docs のコネクタで仕様書を読む（ドキュメント `RNXpL7ry9NVkNdhKk6PWuA` → タブ「Tab 1」→ ノード `3ba87816-bb07`）。返る XML の `<doc rev='…'>` から rev を控える
2. XML を GitHub Flavored Markdown にする。要素ごとの対応は次のとおり
   - `paragraph heading='n'` → `#` を n 個。ほかの段落は空行で区切る
   - `list`（bullet・ordered・check）→ `-`・`1.`・`- [x]`／`- [ ]`
   - `table` → 1行目を見出し行にした表。セルの中の `|` は `\|` にし、セル内の段落は空白でつなぐ
   - `bold` → `**…**`（隣り合う太字はつなぐ。`**a****b**` は GitHub で崩れるため）、`code` → `` `…` ``
   - `codeBlock` → 言語付きのコードブロック（本文は CDATA にある）
   - `date` → 値、`mention` → `@名前`
3. 埋め込みの図（`embed`）は、図のノードを読み、図の中の文字を文章にした引用ブロックで置き換える（下の表）
4. 題名と日付の行の後に「スナップショットである」旨の注記を置き、その rev と日付、この README の版を更新する
5. 確かめる: XML のすべての段落の文が spec.md にある、表の行の列数がそろう、`**` が GitHub の規則で正しく開閉する（rev 238 では段落814件・表20個・図4点で確認した）

| 図（元の見出し） | ノード | spec.md での場所 |
| --- | --- | --- |
| 共通ライブラリの公開から寄り添いノートへの反映 · 4段階 | `e5a80e58-b2af` | 3.4 共通ライブラリとバージョン管理 |
| 座席マップ · 8人村、3つの録音操作 | `62df9f01-d4e6` | 4.1 座席マップと方向スワイプ |
| ソロプレイの進行 · 6段階の繰り返し | `09b84181-7fab` | 6.1 ゲームの流れ |
| 開発ロードマップ · 4段階、3つのゲート | `014e3e8a-16da` | 11. 開発ロードマップ・評価・未決事項 |
