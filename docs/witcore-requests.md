# witcore への要望（TV-01）

人狼（Village Log）が共通ライブラリ `@withub-project/witcore` 1.0.0 に求めることをまとめる。型は設計 8 の写しを `src/domain/ports/witcore.ts` に置き、同じテストを本物にもかける契約テストを `tests/contract/witcore.contract.ts` に置いた。witcore のリポジトリの CI でも、この契約テストを本物にかけてほしい（EXT-02・EXT-04）。

> 2026-12-21: 0.2.0 の型と採点を取り込んだ（ADR 0016）。3 は README の「乱数の方式」、4 は `embed/node`、6 は単体テストで応えられている。2・5・7 はまだ。

## 1. 契約テスト

| 関数 | 対象 | 主な内容 |
| --- | --- | --- |
| `describeEmbedderContract` | witcore/embed | 次元、決定性、類似度の対称性と自己類似1、意味の近い文の方が近い |
| `describeRankContract` | witcore/scoring | 重み付きの和、高い順、型ごとの件数と合計、理由の要素、seed による同点の決着の再現 |
| `describeSpeechContract` | witcore/speech | 方式とモデルの版、切れ目の順、離したときの確定、聞き取れないときの null |

## 2. モデルの検査は「塊ごとのハッシュ」で（PLAN §3.3(2)）

- Web Crypto の `crypto.subtle.digest` は一括計算しかできず、100MB を超えるモデルを丸ごとメモリに置く必要がある
- モデルを 4〜8MB の塊に分け、塊ごとの SHA-256 を並べた表（マニフェスト）で検査してほしい。ネイティブの digest のまま、ダウンロードしながら検査でき、ピークのメモリを抑えられる
- マニフェスト自体のハッシュは witcore の版に埋め込み、モデルの版は witcore の版で決まるようにする（仕様 3.4）

## 3. seed 付きの採点

- `rank(cands, cfg, seed)` の同点の決着は、同じ seed と同じ候補なら、実行環境（ブラウザ・Node・Worker）によらず同じにしてほしい（ソロの再現性。仕様 10）
- 使う乱数のアルゴリズムと版を README に書き、変えるときはマイナー版を上げる（結果が変わるため。仕様 3.4 の版番号の付け方）

## 4. Node で埋め込みを動かす方法

- 分類層の学習（NLU-06）と CI の評価セットで、Node 24 から同じモデル・同じ結果の埋め込みを使いたい
- ブラウザ専用の API に頼らない入り口（例: `witcore/embed/node`）か、Node での使い方の例がほしい

## 5. メモリの少ない端末

- `navigator.deviceMemory` が4以下の端末では、埋め込みは light、音声認識は端末内認識に限る（設計 11.2）。`init({ lowMemory: true })` と `init({ tier: 'light' })` でそう動くようにしてほしい

## 6. 音声のバッファ

- `stop()` の中で、確定した後に音声のバッファをゼロで埋めて捨てる（設計 11.4）。契約テストでは確かめられないので、witcore の単体テストで確かめてほしい

## 7. 配信

- モデルの配信元に CORS と `Cross-Origin-Resource-Policy` を付ける（マルチスレッドの WASM を使う場合。PLAN §3.4、`docs/hosting.md`）
