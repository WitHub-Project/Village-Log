# Village Log 開発計画（PLAN.md）

- 作成日: 2026-12-20
- 対象: `WitHub-Project/Village-Log`（人狼ゲーム REAL ソロプレイ＆リアルタイム支援・攻略アプリ）
- 入力: 仕様書（rev 238、2026-12-18）、設計書（2026-12-20）、CPUセリフライブラリ v2（男女別）、発言アドバイス定型文ライブラリ v1、CPUキャラクター画像（12名）、ロゴ（白・黒）

この文書は「何をどの順で作るか」を、1タスクずつ着手できる粒度で定める。「何を作るか」は仕様書、「どう作るか」は設計書が正で、本書はそれを実装の順番と完了条件に落とし、資料のあいだの食い違いを裁定する。

## 目次

0. [この計画の使い方](#0-この計画の使い方)
1. [入力資料](#1-入力資料)
2. [入力資料から読み取った要点](#2-入力資料から読み取った要点)
3. [技術スタック](#3-技術スタック)
4. [アーキテクチャ（設計への補足）](#4-アーキテクチャ設計への補足)
5. [入力資料の食い違いと裁定](#5-入力資料の食い違いと裁定)
6. [未決事項と仮決め](#6-未決事項と仮決め)
7. [マイルストーンと依存関係](#7-マイルストーンと依存関係)
8. [タスク一覧](#8-タスク一覧)
9. [判断待ち・作業記録](#9-判断待ち作業記録)
10. [追跡表](#10-追跡表)
11. [リスクと対策](#11-リスクと対策)
- [付録A コード上の名前](#付録a-コード上の名前)
- [付録B 配信データの分析結果](#付録b-配信データの分析結果2026-12-20)

---

## 0. この計画の使い方

### 0.1 次のタスクの選び方

1. §8 から、`- [ ]` のタスクのうち「依存」に書かれた ID がすべて `[x]` のものを選ぶ。
2. 👤（人の作業）と 🔗（このリポジトリの外の作業）には着手しない。🔗 は完了条件に書いた兆候（公開された版など）を確かめ、満たしていればチェックを付ける。依存に 👤 や 🔗 が残って進めないときは、§9 に「何を待っているか」を1行書いて次の候補へ移る。
3. 候補が複数あれば、マイルストーンの若い順 → ★（優先経路）→ ID の順に選ぶ。継続運用（OPS）はマイルストーンに属さず、依存がそろった時点で、そのとき進めているマイルストーンのタスクと同列に扱う（OPS-02 は GATE-1 の条件）。
4. 1タスク ＝ 1ブランチ（`task/<ID>-<英語の短い名前>`）＝ 1プルリクエスト。規模 `L` は着手時に分けてよい（分けたら `INF-02a` のように枝番を付けて本書に追記する）。
5. 終わったら、完了条件のコマンドと `pnpm verify` を通し、チェックを `[x]` にして行末に `（完了 YYYY-MM-DD）` を書く。
6. 設計判断をしたら `docs/adr/` に1件書き、本書の該当箇所から参照する。仕様・設計と違う作りにしたら §5 に追記する。
7. BASE-10 の後は `pnpm plan:check`（ID の重複・存在しない依存・循環の検査）を通してから PR を出す。

### 0.2 記号

| 記号 | 意味 |
|---|---|
| ★ | 優先経路（Phase 1 公開までの主な経路。§7.3）。候補が複数あるときに優先する。★ のタスクが依存する ★ なしのタスクも同じ優先度で扱う |
| 👤 | 人の作業（判断・監修・実機での計測・アカウント作成）。エージェントは下準備（手順書・下書き）までしてよい |
| 🔗 | このリポジトリの外の成果物を待つ（共通ライブラリ witcore の公開など） |
| `S` `M` `L` | 規模の目安（S＝半日以内、M＝1〜2日、L＝3日以上） |

### 0.3 完了の定義（全タスク共通）

- `pnpm verify`（lint・型検査・単体テスト・ブラウザテスト・ビルド・サイズ検査）が通る。BASE-08 より前は、その時点で存在するコマンドだけでよい
- 追加した domain の関数には単体テストがあり、domain の行の網羅率90%以上を保つ
- 依存の向き（ui → app → domain）を崩していない（`pnpm lint` が検査する）
- ブラウザ API（DOM・IndexedDB・Web Crypto など）を domain に書いていない
- 本書のチェックと、必要なら §5・§6・§9 を更新した

### 0.4 参照の書き方

「仕様 5.4」＝仕様書の章、「設計 6.1」＝設計書の章、「F-10」＝仕様 7 の機能ID、「GAP-03」＝§5 の項目、「DEC-02」＝§6 の項目。

---

## 1. 入力資料

| 資料 | 版 | 元のファイル | リポジトリでの置き場所（BASE-01） | 役割 |
|---|---|---|---|---|
| 仕様書 | rev 238（2026-12-18） | Claude Doc（https://claude.ai/artifact/RNXpL7ry9NVkNdhKk6PWuA） | `docs/source/spec.md`（スナップショット） | 何を作るか |
| 設計書 | 2026-12-20 | `人狼ゲームREALソロプレイ &リアルタイム支援・攻略アプリ 設計書.docx` | `docs/source/design.docx`・`design.md` | どう作るか |
| CPUセリフライブラリ | v2（男女別。行は v1・v2 混在） | `人狼ソロ CPUセリフライブラリ v2（男女別）.xlsx` | `content-src/cpu-lines.v2.xlsx` | CPU のセリフ1,480文と性格の定義 |
| 発言アドバイス定型文ライブラリ | v1 | `人狼 発言アドバイス定型文ライブラリ v1.xlsx` | `content-src/advices.v1.xlsx` | アドバイス603文 |
| CPUキャラクター（12名） | — | `CPU12名キャラクター.JPG` | `assets-src/characters/cpu12.jpg` | CPU の名前・性別・性格・肖像 |
| ロゴ | — | `logo-optimized.png`（白い絵柄）、`logo-inverted.png`（黒い絵柄）。どちらも背景は透明 | `assets-src/brand/`（絵柄の色で `logo-white.png`・`logo-black.png` と名付ける） | アプリ名「VILLAGE LOG / WEREWOLF GAME STRATEGY」、アイコン |

元のファイルはいずれも利用者の Downloads フォルダ（`%USERPROFILE%\Downloads`）にある（2026-12-20 時点）。食い違ったときは、実装の方法は設計書（新しい）、要件は仕様書、文面と件数はライブラリ（Excel）を正とし、§5 で裁定する。

---

## 2. 入力資料から読み取った要点

### 2.1 作るもの

- 一人で CPU と遊ぶ「ソロプレイ」と、対面の人狼を端末で支える「リアル支援・攻略」の2本柱のブラウザアプリ（PWA）。同じ盤面管理・推理エンジン・判断型AIの上で動く（仕様 1）。
- 端末の中で完結する。音声・ログ・推理結果はサーバーへ送らない。文は生成せず、監修済みの定型文とルール・採点で動く（仕様 2.1、設計 1.1）。
- 音声認識・文の埋め込み・採点は、寄り添いノートと共通の非公開ライブラリ `@withub-project/witcore` を版を固定して使う（仕様 3.4、設計 8）。
- 開発の段階とゲート（仕様 11 のロードマップ）:

| 段階 | 作るもの | ゲート |
|---|---|---|
| 技術検証 | 実機での測定（日本語認識の精度・速度、内訳列挙の時間、電池） | 応答0.8秒・推理300ms以内、電池消費が目標内 |
| Phase 1（ソロ） | 盤面・推理エンジン、GM 進行、CPU の思考と発言、文字入力。**音声なしで公開**し、対戦記録で倍率を調整する | CPU 同士の自動対戦で陣営の勝率が極端に偏らず、テストプレイで進行が破綻しない |
| Phase 2（リアル支援） | 押して話す文字起こし、項目抽出、発言アドバイス、書き出し。ソロの練習モードにも同じアドバイス | 練習会で項目抽出の正解率85%以上 |
| Phase 3（UX） | 読み上げ、声でのソロ対話、最低輝度モード、PWA 化（F-12・F-22・F-23） | 実機テストに合格 |

### 2.2 配信データの実態（Excel の分析結果。詳細は付録B）

- **アドバイス603文 ＝ 67状況 × 3型（整理・質問・主張）× 3レベル（初心者・共通・中級者）**。どの組み合わせもちょうど1文。想定場面は状況ごとに共通で、文にすると140文。差し込み欄は59種（305文が使う）。差し込みなしの文が空の93文は、すべて「差し込み欄が埋まらないときは表示しない」指定。「使わない条件」は15種類の自由記述。シートには空行を含めて999行ある。
- **CPU セリフ1,480文 ＝ 300セット × 4性格（一部は男女別）**。（セット×性格×性別）でちょうど1文で、1セットは1カテゴリ・1状況タグ・1「使える役職」。カテゴリ24種、状況タグ299種、使える役職9種、差し込み欄6種（{対象}{対象2}{対象3}{数}{色}{役職}。敬称は本文に含む）。
- **監修者・承認日は全2,083文で空**。
- 性格ごとの数値（発言確率・疑いのしきい値・騙り率など）は、セリフライブラリのシート「性格の言い回し」にある。
- **結論:** アドバイスもセリフも、文を採点するより先に「いまどの状況か」を判定する処理（セリフ300セット＋アドバイス67状況の判定関数）が仕事の中心になる。文はその状況と性格・性別・レベルで決まる。

### 2.3 キャラクター（画像）

12名（男女6名ずつ）。性格の内訳は、穏やか3（タク・ハル・ヒナ）、強気3（レン・ガク・ルイ）、慎重4（ソウ・ケイ・ミオ・サヤ）、おしゃべり2（ユウマ・アリス）。ソロは5〜12人村（仕様 6.2）なので CPU は最大11体で、12名で足りる。画像は12枚を1枚にまとめた合成画像なので、肖像は切り出して使う。

---

## 3. 技術スタック

### 3.1 方針

設計 1.2 の選定（TypeScript strict・Preact＋Signals・Vite＋vite-plugin-pwa・Comlink・Dexie・witcore 経由の ONNX Runtime Web／Transformers.js・Vitest・Playwright）を確定済みの土台として採用する。そのうえで、設計が決めていない部分（暗号、乱数、データ検証、Excel の変換、層の検査、CI、配信）をここで決める。版は 2026-12-20 に npm で確認した最新版で、すべて完全に固定する（`^` `~` を付けない）。仕様 3.4 の固定方針をアプリの依存すべてに広げる。

### 3.2 採用一覧

| 分野 | 採用（版） | 理由 |
|---|---|---|
| 言語 | TypeScript **6.0.3**（strict、noUncheckedIndexedAccess、exactOptionalPropertyTypes） | 設計 1.2。最新は 7.1.2 だが、層の検査と型つき lint に使う typescript-eslint 8.76.0 の対応範囲が `>=4.8.4 <6.1.0` のため、6 系の最終版に固定する。7 系へは typescript-eslint の対応後に移る（ADR に記録） |
| 実行環境 | Node.js 24 LTS | Vite 8・Vitest 5・ESLint 10 の要件を満たす（開発機は 24.20.0）。テストでも Web Crypto（`globalThis.crypto.subtle`）が使える |
| パッケージ管理 | pnpm 12.30.1（corepack） | 依存の厳格さ、ロックファイル、`save-exact`、`@withub-project` スコープだけ GitHub Packages を見る設定が書ける |
| 画面 | Preact 11.3.0 ＋ @preact/signals 2.12.0 | 設計 1.2（React と同じ書き方で小さい）。11 系が現行。周辺の対応は BASE-03 で確かめ、問題があれば 10 系の最終版に戻す |
| ルーター | wouter-preact 3.13.0（ハッシュ） | 設計 10 はハッシュルーター。約2KB で Preact 11 に対応し、`useHashLocation` がある。preact-iso はパス型が前提で、描画用の追加の依存も要るため採らない |
| ビルド | Vite 8.4.4 ＋ @preact/preset-vite 2.10.6 | 設計 1.2。モジュール Worker と WASM の扱いが簡単 |
| PWA | vite-plugin-pwa 2.0.0（injectManifest、Workbox 7.4）＋ @vite-pwa/assets-generator 2.0.0 | 設計 1.2・11.3。版ごとのキャッシュを自前の `src/sw.ts` で書くため injectManifest。アイコンはロゴから作る |
| Worker との通信 | Comlink 4.4.2 | 設計 1.2。最終更新は 2024-11 だが API が小さく安定している。WRK-01 で薄い包みに閉じ込め、必要なら自前の postMessage に置き換えられるようにする |
| 端末内の保存 | Dexie 4.4.7 | 設計 1.2 |
| 配信データの検証 | Valibot 1.6.0 | 使う関数だけがバンドルに入るので小さい（画面の JS は150KBまで）。同じスキーマを変換スクリプトと実行時の両方で使う |
| Excel → JSON の変換 | read-excel-file 9.3.30（開発時のみ） | 活発に保守されている。SheetJS の npm 版 0.18.5 は更新が止まり既知の脆弱性がある。ExcelJS 4.4.0 は 2024-12 から更新がない |
| スクリプトの実行 | tsx 4.23.16 | 変換・自動対戦・ベンチを TypeScript のまま Node で動かす（パスの別名も解決する） |
| 画像処理 | sharp 0.35.6（開発時のみ） | キャラクター画像から肖像12枚を切り出す |
| 単体テスト | Vitest 5.1.2 ＋ @vitest/coverage-v8 ＋ @vitest/browser-playwright | 設計 12.1。domain は Node で、IndexedDB と CryptoKey の保存は実ブラウザ（ブラウザモード）で試す |
| 性質テスト | fast-check 5.0.1 | 推理の正解テスト（素朴な全列挙と高速版の一致）と、盤面の増分更新が作り直しと一致することの確認 |
| IndexedDB の代用 | fake-indexeddb 6.2.9 | Node での保存層の速いテスト |
| 画面テスト | Playwright 1.66.1 ＋ @axe-core/playwright 4.14.1 | 設計 12.1。Chromium・WebKit・Firefox とスマートフォンの画面サイズ、アクセシビリティの検査 |
| ベンチマーク | tinybench 6.2.5 | 推理と CPU の時間を測り、予算（設計 11.1）を超えたら失敗にする |
| lint・整形 | ESLint 10.17.0 ＋ typescript-eslint 8.76.0 ＋ eslint-plugin-boundaries 7.4.5 ＋ Prettier 3.10.3 ＋ eslint-config-prettier 10.2.0 | 設計 3「依存の向きを ESLint のインポート制限で機械的に守らせる」。boundaries は相対パスの import も層として判定できる |
| サイズ検査 | size-limit 14.3.0 ＋ @size-limit/file | 設計 11.1「画面の JS 150KB以下（圧縮後）」をビルドのたびに検査する |
| 開発用の HTTPS | @vitejs/plugin-basic-ssl 2.3.0 | 実機から LAN で開くとき、マイク・`crypto.subtle`・`randomUUID` に安全なコンテキストが要る |
| CI | GitHub Actions ＋ Dependabot | PR ごとの検査と毎夜の自動対戦。Dependabot は witcore を新版ごとに（仕様 3.4）、ほかはセキュリティ更新 |
| AI の実行 | @withub-project/witcore 1.0.0 🔗 | 設計 8。公開されるまでは domain のポートとフェイク（TV-01）で進める |

### 3.3 暗号: 外部の暗号ライブラリは入れず、Web Crypto API を使う

暗号が関わる場面は3つあり、性質が違うので分けて決める。前提として、仕様 3.1 で HTTPS 接続が必須なので安全なコンテキストが保証され、`crypto.subtle` は対象の全ブラウザ・Worker・Node 24（テスト）で使える。バンドルへの追加は0KB。

**(1) ソロの秘匿情報の暗号化 → Web Crypto の AES-GCM（256bit）**

- 対象: 本当の役職、各 CPU の Knowledge、GM が記録する夜の行動、CPU の見立てのスナップショット、**乱数のシード**（シードがあれば配役を計算し直せるため。GAP-15）。
- 鍵: ゲームごとに `generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])` で作り（取り出し不可）、CryptoKey のまま IndexedDB に保存する。構造化複製で保存でき、取り出し不可の性質も保たれる。
- IV は書き込みごとに96bitの乱数。追加認証データ（AAD）に `gameId`・種類・スキーマ版を入れ、別のゲームへの付け替えや改ざんを復号の失敗として検出する。
- 終了時に復号して平文で保存し直し、鍵を消す（振り返りと書き出しは平文で動く）。
- 脅威モデル（設計 11.4 と同じ水準）: 開発者ツールの IndexedDB 表示などで「うっかり見える」ネタバレを防ぐ。鍵は端末の中にあるので、コンソールから鍵を使って復号する行為やメモリの解析は防げず、対象外とする。ADR に明記する。
- 実装は `src/storage/secret-vault.ts` だけに置く。GM の秘匿状態の正本はメインスレッドの app/solo が持ち、ui には公開の状態だけを渡し、保存するときは必ず SecretVault を通す。cpu Worker には各ラウンドで必要な Knowledge をその都度渡し、Worker は判断と計算のキャッシュだけを持つ（DEC-06）。この脅威モデルでは、メモリ上の平文は守る対象に入らない。

**(2) 配信データとモデルの検査 → Web Crypto の SHA-256**

- このリポジトリで検査するのは配信データ（`content/*.json`、合計で数MB）。`crypto.subtle.digest` の一括計算で足りる。`content/manifest.json` に各ファイルの sha256 と bytes を持ち、アプリに同梱する初期版の manifest は、そのハッシュをアプリのコードに埋め込む。
- モデル（100MB超）の検査は witcore の責務（設計 8）。`digest` は一括計算しかできず全体を一度メモリに置く必要があるので、witcore には「モデルを4〜8MBの塊に分け、塊ごとのハッシュ表で検査する」方式を要望する（ネイティブの digest のまま、ダウンロードしながら検査でき、ピークのメモリを抑えられる）。ファイル全体を逐次ハッシュする必要が出たら hash-wasm 4.13.0（WASM、逐次計算に対応）を候補にする。要望は TV-01 で `docs/witcore-requests.md` に書く。
- 将来、配信データを別オリジン（CDN）から出す場合は、manifest に Ed25519 の署名を付けて Web Crypto で検証する（対応しない端末があれば @noble/ed25519 3.3.0）。初版では要らない。

**(3) ソロの乱数（暗号ではない）→ pure-rand 8.4.2、シードの生成だけ `crypto.getRandomValues`**

- 求められているのは「同じシードと同じ操作なら同じゲーム」（仕様 10）という再現性で、暗号論的な乱数は再現できないので使わない。
- 用途ごとに系列を分ける（配役／CPU ごと・日・ラウンド／同点の決着）。シードと用途名から系列を派生させ、あなたの操作が配役の乱数をずらさないようにする。
- pure-rand は版を完全に固定し、決まったシードの最初の値を並べたゴールデン値テストで、版を上げたときの変化を検出する。domain は `Rng` のポートだけを知り、実装は app 層から渡す（設計 3「共通ライブラリの実体は引数で受け取る」と同じ考え方）。
- ID は `crypto.randomUUID()` で作る。

**採らなかったもの**

- crypto-js: 開発が終了し、遅く、定数時間でない。
- libsodium.js: WASM を含めて大きく、150KB の予算を圧迫する。Web Crypto で用途を満たせる。
- @noble/ciphers などの JS 実装: 監査済みで品質は高いが、Web Crypto が全対象環境で使えるので要らない。

### 3.4 配信（ホスティング）

- 要件: 静的ファイルの配信、独自ヘッダー（CSP・Permissions-Policy・必要なら COOP/COEP）、最大400MBのモデル配信の通信費。
- ONNX Runtime Web をマルチスレッドで動かすには SharedArrayBuffer、つまり cross-origin isolation（`Cross-Origin-Opener-Policy: same-origin` と `Cross-Origin-Embedder-Policy: require-corp`）が要る。その場合はモデルの配信元にも CORS と `Cross-Origin-Resource-Policy` が要る（Safari は `credentialless` に対応しないので `require-corp` を前提にする）。シングルスレッドで予算に収まるなら要らない。TV-03・TV-06 の結果で GATE-0 が決める（DEC-14）。
- CSP の `script-src` には、WebAssembly のために `'wasm-unsafe-eval'` が要る。
- 推奨: Cloudflare Pages（または Workers の静的アセット）＋ R2（モデル）。ヘッダーを `_headers` に書け、R2 は転送料がかからないのでモデル配信の費用が読める。代わりの候補は Netlify・Vercel（ヘッダーは書けるが、モデルの転送が高くつく）。GitHub Pages は独自ヘッダーを書けないので使えない。決定は DEC-03・DEC-04。

---

## 4. アーキテクチャ（設計への補足）

設計 2・3 の層とスレッドをそのまま使う。

```
ui（Preact） → app（ユースケース） → domain（純粋関数） → witcore の型（domain/ports）
                 │                         ▲
                 ├→ storage（Dexie・Web Crypto）
                 └→ workers（speech / brain / cpu）─┘
```

この計画で加えるもの（設計への補足）:

- `src/domain/ports/witcore.ts`: 設計 8 の型を写したポート。witcore の公開まではフェイクの実装で動かし、公開後は型の再輸出に差し替える（TV-01・TV-05）。
- `src/domain/seating/`: 座席の角度判定（設計 12.1 は domain の単体テストの対象に挙げている）。
- `src/domain/content/types.ts`（配信データの型）と `src/app/content/schema.ts`（Valibot のスキーマ）。domain は Valibot に依存しない。
- 配信データの追加: `characters.v1.json`・`personalities.v1.json`・`dictionaries.v1.json`・`classifier.v1.json`（GAP-05・GAP-11）。
- IndexedDB の追加ストア: `gameSecrets`（暗号文）と `gameKeys`（CryptoKey）（GAP-15）。
- GM の秘匿状態の正本は app/solo が持ち、ui には公開の状態だけを渡す。保存は SecretVault で暗号化する（DEC-06）。workers から storage への依存は作らない。
- 共通ライブラリ witcore は別のリポジトリで作り、このリポジトリは使う側として契約テストと要望を渡し、進み具合を EXT-01〜EXT-06 で追う（DEC-15）。

---

## 5. 入力資料の食い違いと裁定

| ID | 食い違い・不足 | 裁定（既定） | 反映するタスク |
|---|---|---|---|
| GAP-01 | 名前: リポジトリとロゴは Village Log、設計は `jinro-real`（リポジトリ名・DB 名） | リポジトリ名は Village-Log で確定（設計 12.3 の未決を解消）。IndexedDB 名は `village-log` に改める（データがまだないので、今なら費用がかからない） | STO-01 |
| GAP-02 | キャラクター画像のユウマ・アリスは「おしゃれ / Stylish」、ライブラリと設計は「おしゃべり（chatty）」 | おしゃべりとして扱う。画像の表記の修正を作者に頼む | CNT-06 |
| GAP-03 | 仕様 6.5 の「慶重」 | 「慎重」の誤記として扱う | — |
| GAP-04 | チャットの色: シート（穏やか緑・強気赤・慎重青・おしゃべり橙）と、画像の枠（ベージュ・赤・青・紫）が違う | ダークテーマに合わせて決める（DEC-10） | UI-01 |
| GAP-05 | 設計の `content/` にキャラクター名簿と性格の数値がない | `characters.v1.json`・`personalities.v1.json` を加える | CNT-05・CNT-06 |
| GAP-06 | CPU セリフに「想定場面」「使わない条件」の列がない（仕様 9 は使わない条件あり、設計 9・11.2 は埋め込み前提） | CPU セリフは埋め込まない。選び方は「セットの状況判定＋優先度＋最近使ったかの減点＋シード乱数」。これで Phase 1 の CPU は witcore の埋め込みなしで動く | CPU-04・CPU-12 |
| GAP-07 | 設計 11.2「約2,000件×384次元で約3MB」 | 実際に埋め込むのはアドバイスの想定場面140文（約0.2MB）と分類用の重みだけ | STO-06 |
| GAP-08 | セリフの24カテゴリが仕様 5.2 の分類（約25）と合わない（朝の反応・処刑反応・遺言・勝敗・ユーザーへの反応・パワープレイなど） | 対応表を作る（カテゴリごとの既定＋状況タグ単位の上書き） | NLU-03 |
| GAP-09 | 設計 4.2 は段階の変化を事実として記録するが、4.1 の Fact に該当する種類がない。夜の行動、非CO宣言、質問・回答の関係もない | DOM-01 で型を補って凍結してから IndexedDB の v1 を作る（`phase`・`nonCo`、relation に `question`・`answer`。夜の行動は公開事実にせず GM の秘匿ログの型にする。平和な朝は phase と襲撃の不在から導く） | DOM-01 |
| GAP-10 | 倍率を掛ける範囲: 仕様 5.4 は人狼陣営（人狼＋狂人）、設計 6.2 は人狼の組 W だけ | 設計 6.2 を採る（表示するのは人狼の確率で、W だけに掛けると列挙と重みを分けて計算できる）。素朴な全列挙（オラクル）は両方式を切り替えられるようにし、自動対戦で比べられるようにする | INF-01・INF-05 |
| GAP-11 | 典拠のない配信データ: `rules.v1.json`（初期値は仕様 5.3・5.4 にある）、`regulations.v1.json`（9人・12人以外の構成が未定）、分類の例文と重み、言い換え辞書 | 仮の値で作り（draft）、公開前に人が監修する | CNT-07〜CNT-10・REL-03 |
| GAP-12 | 監修者・承認日が全2,083文で空 | 開発中は draft として使い、公開前のゲートで人が承認する | REL-03・GATE-2 |
| GAP-13 | ストア構成: 仕様 9（cpuMinds・votes・nightActions・relations など）と設計 9 が違う | 設計 9 を正とする（投票と関係は facts に、CPU の知識と夜の行動は暗号化ストアに） | STO-01 |
| GAP-14 | ソロの人数（5〜12人）とキャラクター12名 | CPU は最大11体で足りる。15人村はリアル支援だけで使う | CNT-06・UI-04 |
| GAP-15 | 設計は players の本当の役職だけを暗号化する | knowledge（CPU 分）、夜の行動、CPU の見立て、シードも暗号化する | STO-02 |
| GAP-16 | アドバイスのレベル: 各（状況×型）に初心者・共通・中級者の3文がある | 利用者が初心者なら「初心者＋共通」、中級者なら「中級者＋共通」を候補にする | ADV-07 |
| GAP-17 | 仕様 6.7 の振り返りは定型文で「勝負どころ」を示すが、F-11（アドバイス）は Phase 2 | Phase 1 は推理の根拠で示し、定型文は Phase 2 で加える | APP-03・ADV-08 |
| GAP-18 | 設計 1.2 の TypeScript と、最新の 7 系 | 6.0.3 に固定する（§3.2） | BASE-03 |
| GAP-19 | 仕様 5.4・設計 6.1 は「潜伏している本物」の内訳も同じ重みで数えるため、占い師 CO が1人だけでも、潜伏の内訳の数が多く、名乗った人の人狼度が6割を超える（CPU の村人が本物の占い師に投票する） | 役職ごとの「潜伏の重み」（占い師0.05・霊能者0.5・騎士1。仮）を内訳の重みに掛ける。オラクルと高速版の両方に入れ、性質テストで一致を確かめる。値は rules.v1.json で配信し、EVAL-01 で調整する（ADR 0005） | CPU-02・INF-05・CNT-08 |
| GAP-20 | 仕様 6.6 の初級（確定情報だけで推理）では、CPU 同士の12人村で村人陣営の勝率が16%まで下がる。わざとの矛盾（庇い・意見の変更）は初級の CPU が使わない特徴なので効かない。上級は票分けで人狼が弱くなり65%を超える。霊能者の潜伏の重み0.5では、名乗った霊能者の人狼度が6割近くになり、多くの対戦で霊能者が吊られる | 初級: 騙りを×0.1、騙りは前に占った人へ逆の結果を出す（C-03。確定情報で偽物と分かる）、人狼は仲間を守らず村人のふりの見立てで投票、狂人は白い人を狙わない、村人陣営は投票宣言の多い人に寄せる。上級: 人狼は仲間の入れた人が3票差で先頭のときだけ避け、自分の宣言どおりに入れる。霊能者の潜伏の重みを0.25にする（ADR 0007、docs/tuning-log.md） | CPU-14・CPU-16・CNT-08 |
| GAP-21 | 設計 7.2 の絞り込みは約20〜50文 | 典型の盤面で14〜42文。状況が少ない盤面では20文を下回るが、型ごとに1文は選べるのでそのままにする。意味の近さは witcore の埋め込みがつながるまで0（ADR 0010） | ADV-07 |
| GAP-22 | 仕様 6.7 の「公開後の CPU の見立て」は、どの CPU の見立てかを決めていない | 村人陣営の CPU（狂人を除く）の見立ての平均を出す。スナップショットは日の終わりと、人狼度か真贋が0.15以上動いたか新しい矛盾が出たときだけ保存する | APP-03・APP-04 |
| GAP-23 | 設計 4.1・PLAN §3.3(1) の秘匿情報は役職・知識・夜の行動・CPU の見立て・シード | ソロの再開のため、進行の状態まるごと（`soloState`）も暗号化して置く。設定は `soloSetup:<id>` に残し、作るときと再開のときに読む（ADR 0011） | UI-05 |
| GAP-24 | REL-04 の完了条件は「`pnpm licenses` が一覧を作る」 | `pnpm licenses` は pnpm の組み込みのコマンドで、同じ名前のスクリプトは呼ばれない。一覧は組み込みの `pnpm licenses list --prod`、表記のファイルはスクリプト `pnpm licenses:notices` が `public/THIRD_PARTY_NOTICES.txt` に書く | REL-04 |
| GAP-25 | 仕様 4.3・4.4 は「確信度0.9以上は自動で確定」「認識の信頼度が低い発言は聞き取れませんでした」とだけ決め、音声認識の信頼度と事実の確信度の関係や「低い」の値を決めていない | 事実の確信度は、認識の信頼度を上限にする（0.9未満の認識なら宣言も確認待ち）。認識の信頼度0.5未満は「聞き取れませんでした」、2回続いたら手入力を案内する（どちらも仮の値。REAL-11 の実機と EVAL-03 で決める） | REAL-05 |
| GAP-26 | 設計 10.2 は座席マップを SVG で描く。設計 4.1 はあなたの Knowledge を knowledge ストア（平文）に置く | 席は SVG の上に重ねた HTML のボタン（48px 以上、読み上げとキーボードで選べる）。卓だけ SVG で描く。リアルのあなたの役職と仲間は knowledge ストアに置き、次のゲームに引き継ぐ設定には残さない。ゲームを消すときは、そのゲームの設定（キーが `…:<id>` のもの。盤面のメモ・ソロの設定）も消す | REAL-03・REAL-04 |
| GAP-27 | 仕様・設計は電池の残りが「少ない」とき軽量モードを勧めるとだけ書き、最低輝度の暗さと方位での回転の基準を決めていない | 電池は残り20%以下で充電していないとき（`LOW_BATTERY = 0.2`）に勧める。最低輝度は通知のほかを `brightness(0.45)` で暗くする。方位での回転は既定でオフ、オンにしたときの向きを基準に回し、平らに置いたとき（傾き15°以内）だけ回して中央ボタンを押している間は止める。値は実機（TV-04）で見直す | UX-03・UX-04・UX-06 |
| GAP-28 | 仕様 11.1 はアドバイスの「使った／役に立った」を端末内に残すとだけ書き、置き場所と、記録係の村の振り返りを決めていない | ゲームごとに設定 `adviceFeedback:<id>` に置く（GAP-26 によりゲームを消すと一緒に消える。送らない）。人狼度の当たり方は、各日の人狼度の上位（人狼の数だけ、あなたを除く）に実際の人狼が何人入ったか。記録係の村は席にいない見る人として振り返り（誰の役職の知識も使わない）、勝負どころのアドバイスは出さない。役職を入れる画面の前に、あなたの役職が出ると確かめる | REAL-12 |
| GAP-29 | 仕様 F-04 の音声入力は本物のエンジン（REAL-11・witcore の初版 TV-05）がまだない | それまで音声認識の Worker は台本（画面テストと診断）があるときだけ使えると答え、ないときは「この端末で使える音声認識のエンジンがまだありません」で失敗にする。リアルの村は音声入力を使えないと出して手入力で続け、ソロは「声で話す」を出さない。ソロは声で話すかに関わらず音声の Worker を開くので、REAL-11 で「声で話す」を押したときに開くように変える。2026-12-21 に本物をつないだ（ADR 0018）。モデルを一緒に配らないビルド（`pnpm build` だけ）は今も同じ動き。ソロは「声で話す」の中の「音声入力を始める」を押すまでモデルを読み込まない | UX-02・REAL-05・REAL-11 |
| GAP-30 | 仕様 F-12 の読み上げは「同じ内容を繰り返さない」とだけ書く | 同じ文はその日のうちに1回だけ（画面を開いている間の記憶。開き直すとまた読む）。声は日本語のもの（lang が ja で始まる）から選び、なければ端末の既定。ソロの CPU は性格の `voice.pitch`・`voice.rate` で読む | UX-01 |
| GAP-31 | 本番のゾーン withub.jp で Cloudflare の Web Analytics（RUM）が自動設定になっていて、ページに解析のスクリプトを差し込む（外部の解析ツールは入れない約束）。ホスト名ごとに外す規則は Pro 以上でしか使えず、ゾーンで切ると同じゾーンのほかのサイトも止まる | このアプリのページ（`/`・`/index.html`）に `Cache-Control: public, max-age=0, must-revalidate, no-transform` を付け、Cloudflare に書き換えさせない（差し込みを止める）。ゾーンの設定は変えない | REL-01・REL-05 |
| GAP-32 | 仕様 3.4 の共通ライブラリの名前 `@withub-project/ai-core` は仮だった | 名前を `@withub-project/witcore` に決めた（部品は speech・embed・scoring のまま）。文書・コード・lint の規則・Dependabot の設定・モデルの配信先の仮の URL を書き換えた。ただしゲームの記録に保存する版の項目名 `versions.aiCore` は、保存済みのデータ・移行のテストの記録・再現テストの正解ファイルと互換を保つため旧名のまま | EXT-01 |
| GAP-33 | 仕様 6.3・6.5 では、あなたの質問に名指しされた CPU は次のラウンドで答える。遊んだ人から、答えがほかの発言に混ざって流れが分かりづらいと言われた。チカの名前を変えたいとも言われた | 質問すると、ラウンドを進めずに相手がすぐ答え、ほかの CPU が1人まで反応する（みんなへの質問は全員が答える）。直前の発言の訂正・ニックネーム・質問の内容の書き込み・役職の人数の表示を加え、チカをサヤに改める（id と肖像は変えない。ADR 0014） | UX-08 |
| GAP-34 | 設計 11.4 は外部の解析ツールを入れないと決めていた | ユーザーの決定で、Google アナリティクスだけを例外にした。Google のスクリプトは読まず、開いた画面の種類だけを直接送る。設定で止められる（ADR-0015） | REL-04 |
| GAP-35 | 仕様 3.4・設計 8 は witcore 1.0.0 を GitHub Packages から取り込む | 寄り添いノートと先にそろえるため、0.2.0 のファイルを `vendor/` に入れ、型と採点（rank）だけを本物にした。音声認識と埋め込みはフェイクのまま（モデルの配信元 DEC-03 を待つ）。点が同じアドバイスの並びが変わる（ADR 0016） | TV-05・ADV-07 |
| GAP-36 | 設計 8 はモデルを別のドメインの `witcore/{版}/...` から取り、設計 11.2 はメモリの少ない端末を端末内認識に限るとしている | アプリと同じサイトの `/models/<SHA-256 の先頭16文字>/...` から配る（版だけが上がったときに取り直さない）。witcore に端末内認識との切り替えがまだないので、メモリの少ない端末（分からない iPhone などを含む）では注意を出し、本人が押したときだけ読み込む。止めるかは GATE-0 で決める（ADR 0018） | REAL-11・EXT-05・GATE-0 |
| GAP-37 | 仕様 6.3・8 は、定型ボタンを「〇〇を疑う」「〇〇に質問」「次へ」とし、投票と夜は名前を選ぶとだけ書く。朝の知らせの画面は書かれていない | ボタンを「疑う」「質問」「みんなの話を聞く」に短く改め、投票と夜は選んでからもう一度押して決める。日が変わったときに朝の知らせを1回出す（ADR-0020） |
| GAP-38 | 設計 4.2 の段階の遷移には、投票（vote）から議論（day）へ戻る道がない | ソロで「投票へ」を押し間違えたときのため、最初の投票で誰もまだ投票していないときだけ vote → day に戻れる（できごと `backToTalk`、段階の事実として記録する）。ラウンドを使い切って投票に来たときは、議論をあと1ラウンド残す。リアル支援は使わない（ADR-0021） | UX-12 |
| GAP-39 | 仕様 8 の盤面の表示（CO表・生死一覧・人狼度と根拠・ライン候補）に、投票の結果がない | ソロの盤面に「投票の結果」を足し、全部の日の投票と決選投票を、入れられた人ごとに票数と入れた人の名前で出す。リアルの村の盤面には出さない（ADR-0023） | UX-14 |
| GAP-40 | 仕様 5.4・6.6 は、CPU の見立ても画面の人狼度と同じ倍率を使う | CPU 同士の対戦で測った特徴の付き方に合わせ、CPU の見立てだけ別の倍率を使い、対抗のいない占い師・霊能者・騎士の名乗りを本物の側に寄せる。画面の人狼度・リアル支援・アドバイスの倍率は変えない（人どうしの対戦での当たり方は、CPU 同士の結果からは言えない。ADR-0024） | CPU-17 |
| GAP-41 | 仕様 6.3・6.5 は、CPU が1ラウンドに0〜1回ずつ話し、「次へ」で次のラウンドへ進むと書く | 発言を1つずつ進め、CPU が直前の発言を聞いて次に話す人と中身を決める。1ラウンドは生きている CPU の7割の数の発言（最後は全員ぶん）で、同じ人が2回話すことも話さないこともある。議論は自動で進み、「話を止める」で止められる（ADR-0025） |
| GAP-42 | 仕様 4.1・8 は、プレイヤー名を席の順に登録するとだけ書き、名前を書かない席と、席の入れ替えを決めていない。投票の手入力は1票ずつ | 名前は任意にし、書かない席は番号を名前にする。設定の座席の図でドラッグすると席が動き、選んだ形の並びに収まる。投票の記録は、投票先を先に選んで投票した人をまとめて選び、続けて入れられる（ADR-0027） | UX-16 |
| GAP-43 | 仕様 4.1 の円は、話した人を選ぶためだけのもの。投票の入れ方は手入力（定型ボタン）とだけ書く | 投票の段階では、円の名前を押して投票先と投票した人を選び、真ん中のボタンで記録する。同じ段階で声で話すときは、ボタンで切り替える（ADR-0028） | UX-17 |
| GAP-44 | GAP-41 では、ソロの議論が画面を開くと自動で始まる | 止めた状態で開き、「みんなの話を聞く」で始める。発言の間の基準は 1.5 秒から 2.1 秒にする（ADR-0029） | UX-18 |
| GAP-45 | 仕様 8 は、手で記録した票の取り消しを決めていない。GAP-43 の円では、入れ直して置き換えられるが、票をなくせない | 投票の円の下に「訂正」を置く。選んでいる途中は1つ前に戻し、記録した後は直す人と正しい投票先を選んで直すか、票を消す（ADR-0030） | UX-19 |

---

## 6. 未決事項と仮決め

止めずに進めるため、既定値を置いて先に進む。既定値を変えるときは ADR に書く。

| ID | 事項 | 既定値（仮決め） | 決める人・期限 | 影響するタスク |
|---|---|---|---|---|
| DEC-01 | 画面を Preact で作るか、寄り添いノートとそろえるか（設計 12.3） | Preact 11 で作る。画面は app の公開関数と Signals だけに依存させ、作り替えられるようにする | 👤 UI-01 の着手前 | UI-01 以降 |
| DEC-02 | 埋め込みモデルと次元数（設計は384を前提） | witcore 側で決める。witcore 0.2.0 は ruri-v3-30m の256次元で、本書のフェイクも256次元に合わせた（ADR 0016） | 🔗 witcore・TV-05 | NLU-04・STO-06 |
| DEC-03 | モデル配信のドメインと仕組み（設計 12.3。models.withub.jp は仮置き） | **寄り添いノートと同じ方法に決定**（2026-12-21、利用者。ADR 0018）: アプリと同じサイトの `/models/`。25 MiB を超えるものは分けて置き、Worker がつなぐ | 決定済み | REL-01・UX-05・REAL-11 |
| DEC-04 | アプリの配信先 | Cloudflare Pages（または Workers の静的アセット） | 👤 REL-05 まで | REL-01・REL-05 |
| DEC-05 | IndexedDB 名 | `village-log`（GAP-01） | STO-01 で確定 | STO-01 |
| DEC-06 | GM の秘匿状態をどこに置くか | メインスレッドの app/solo が正本を持ち、ui には公開の状態だけを渡す。保存は SecretVault で暗号化し、cpu Worker には必要な Knowledge をその都度渡す（Worker から storage への依存を作らない）。ADR に記録 | APP-02 | APP-02・WRK-03 |
| DEC-07 | 倍率を掛ける範囲 | 人狼の組 W だけ（GAP-10） | INF-05 で ADR | INF-01・INF-05 |
| DEC-08 | 5〜8・10・11・15人村の役職構成 | CNT-07 で仮案を作って draft にし、👤 監修で確定 | 👤 REL-03 まで | CNT-07 |
| DEC-09 | ソロの「CPU の性格を指定」の操作 | キャラクターを選ぶ（性格はキャラクターに固定）。「おまかせ」は性格が偏らないように選ぶ | UI-04 | UI-04 |
| DEC-10 | 性格ごとの色 | シートの4色（緑・赤・青・橙）をダークテーマ用に調整し、画像の枠色は肖像の背景にだけ使う | 👤 UI-01 | UI-01 |
| DEC-11 | 定型文とセリフの監修者と承認の流れ | Excel の「監修者」「承認日」列に記入し、`pnpm content:check --release` で検査する | 👤 REL-03・GATE-2 | REL-03 |
| DEC-12 | 練習会の音声データの保管 | このリポジトリには入れない。非公開の別の保管先に置き、同意の記録を残す | 👤 EVAL-02 | EVAL-02 |
| DEC-13 | 埋め込みを端末で作るか、ビルド時に作って配るか | 端末で作る（140文なので軽い）。TV-06 の計測で遅ければビルド時に切り替える | GATE-0 | STO-06 |
| DEC-14 | マルチスレッドの WASM（COOP/COEP）を使うか | TV-06 でシングルスレッドが予算内なら使わない | GATE-0 | REL-01 |
| DEC-15 | 共通ライブラリ witcore（1.0.0）を誰がどこで作るか（設計 12.2 では技術検証の作業） | WitHub-Project の別の非公開リポジトリで、寄り添いノートと共同で作る。計画はそのリポジトリに置き、このリポジトリは EXT-01〜EXT-06 で進み具合を追う | 👤 TV-01 の完了まで | EXT-01〜EXT-06・TV-05 |

課金と攻略サイトの記事は、設計 1.2 のとおり本書の範囲に含めない。

---

## 7. マイルストーンと依存関係

### 7.1 マイルストーンとゲート

```mermaid
flowchart LR
  M0[M0 基盤] --> M1[M1 技術検証]
  M1 --> G0{GATE-0}
  M1 --> M2[M2 Phase 1 ソロ]
  G0 --> G1{"GATE-1<br/>ソロを音声なしで公開"}
  M2 --> G1
  M2 --> M3[M3 Phase 2 リアル支援]
  G1 --> G2{GATE-2}
  M3 --> G2
  M3 --> M4[M4 Phase 3 UX]
  G2 --> G3{GATE-3}
  M4 --> G3
```

ゲートは人がサインする項目で、タスクがゲートに依存するのは、ゲートの結果で作り直しになりうるものだけにする。たとえば Phase 2 のドメインの作業は GATE-1 を待たずに始められる（優先順位は §0.1 のとおりマイルストーンの順）。

### 7.2 作業のまとまりの依存

```mermaid
flowchart TD
  BASE[BASE 基盤] --> DOM[DOM・RULE 型・盤面・ルール]
  BASE --> PORT[TV-01 witcore のポートとフェイク]
  EXT[EXT witcore 1.0.0（別リポジトリ）] -.-> NLU
  EXT -.-> REAL
  DOM --> INF[INF 推理]
  DOM --> CNT[CNT 配信データ]
  DOM --> GM[GM 進行]
  DOM --> NLU[NLU 発言の理解]
  PORT --> NLU
  INF --> CPU[CPU 思考とセリフ]
  CNT --> CPU
  GM --> CPU
  NLU --> CPU
  DOM --> STO[STO 保存と暗号]
  CNT --> STO
  INF --> WRK[WRK brain・cpu Worker]
  CPU --> WRK
  STO --> WRK
  WRK --> APP[APP アプリ層]
  STO --> APP
  APP --> UI[UI 画面]
  CPU --> SELF[自動対戦と調整]
  UI --> G1{GATE-1}
  SELF --> G1
  INF --> ADV[ADV アドバイス]
  CNT --> ADV
  DOM --> REAL[REAL リアル支援]
  ADV --> REAL
  PORT --> REAL
  REAL --> G2{GATE-2}
  REAL --> UX[UX 読み上げ・PWA]
  UX --> G3{GATE-3}
```

### 7.3 優先経路（★）

BASE-02 → BASE-03 → BASE-04・BASE-06 → DOM-01 → DOM-02 → DOM-03 → INF-01 → INF-02 → INF-05 → INF-06 → CPU-01 → CPU-02 → CPU-03 → CPU-04 → CPU-12 → CPU-13 → WRK-03 → APP-02 → UI-05 → UI-06 → UI-11 → GATE-1。並行して CPU-13 → CPU-15 → CPU-16 → GATE-1。

★ は優先度の目印で、計算した最長経路ではない。★ のないタスク（CPU-05〜CPU-07、NLU-05、GM-03、STO-02 など）も、★ のタスクの依存であれば先に済ませる。公開の時期は witcore（EXT-06）にも左右される（§11）。

---

## 8. タスク一覧

### M0 基盤

- [x] **BASE-01** 入力資料をリポジトリに取り込む `S`（完了 2026-12-20）
  - 依存: なし
  - 内容: §1 の6資料を所定の場所に置く。設計書は `pandoc -t gfm --wrap=none` で Markdown にする。仕様書は Claude Docs のコネクタで読み（rev を控える）、Markdown にする（埋め込みの図4点は説明文で代える）。`docs/source/README.md` に出どころ・取得日・rev・SHA-256 と「正はどこか」を書く。合計約3MB なので Git LFS は使わない
  - 成果物: `docs/source/{spec.md,design.md,design.docx,README.md}`、`content-src/{advices.v1.xlsx,cpu-lines.v2.xlsx}`、`assets-src/characters/cpu12.jpg`、`assets-src/brand/{logo-black.png,logo-white.png}`
  - 完了条件: 上のファイルがそろい、README の SHA-256 が `sha256sum` の結果と一致する
  - 参照: §1

- [x] **BASE-02** ツールチェーンを固定する `S` ★（完了 2026-12-21）
  - 依存: なし
  - 内容: `.nvmrc`（24）、`package.json` に `"engines": { "node": ">=24 <25" }` と `"packageManager": "pnpm@12.30.1"`、`.npmrc`（`save-exact=true`、`engine-strict=true`、`@withub-project:registry=https://npm.pkg.github.com`）、`.editorconfig`、`.gitattributes`（`* text=auto eol=lf`。xlsx・docx・png・jpg・webp は binary）、`.gitignore`
  - 完了条件: `pnpm --version` が 12.30.1 を返し、`node --version` が v24 系。`corepack enable` が権限不足で失敗する Windows では `npm install -g pnpm@12.30.1` で入れる（版は packageManager と同じにする）
  - 参照: 仕様 3.4（版の固定）

- [x] **BASE-03** Vite・Preact・TypeScript の雛形を作る `S` ★（完了 2026-12-21）
  - 依存: BASE-02
  - 内容: §3.2 の版で vite・@preact/preset-vite・preact・@preact/signals・typescript を入れる。tsconfig は strict・noUncheckedIndexedAccess・exactOptionalPropertyTypes・verbatimModuleSyntax・noImplicitOverride。層ごとの別名（`@domain/*` `@app/*` `@storage/*` `@workers/*` `@ui/*`）。「Village Log」と出すだけの画面。Preact 11 と preset-vite の組み合わせに問題があれば 10 系の最終版に戻し、ADR に書く
  - 完了条件: `pnpm build` と `pnpm typecheck` が成功する
  - 参照: 設計 1.2

- [x] **BASE-04** ディレクトリの骨格と層の説明を置く `S` ★（完了 2026-12-21）
  - 依存: BASE-03
  - 内容: 設計 3 の木構造に §4 の補足を加えて作る（`src/domain/{board,rules,inference,utterance,advice,gm,cpu,seating,content,ports}`、`src/app/{solo,real,review,content,shared}`、`src/workers`、`src/storage`、`src/ui/{screens,seatmap,components}`、`src/sw.ts`、`content/`、`content-src/`、`assets-src/`、`eval/`、`scripts/`、`tests/{e2e,contract,replay,fixtures}`）。各層に README（責務と使ってよいもの。設計 3 の表）
  - 完了条件: `pnpm build` が成功し、各層に README.md がある
  - 参照: 設計 3

- [x] **BASE-05** lint・整形と、層の向きの機械的な検査 `M`（完了 2026-12-21）
  - 依存: BASE-04
  - 内容: §3.2 の ESLint 一式。eslint-plugin-boundaries の規則: domain → domain だけ（witcore は `import type` のみ）、app → domain・storage・workers の公開 API、workers → domain・witcore、storage → dexie・domain の型、ui → app・ui、scripts・eval・tests は制限なし。domain では `window`・`document`・`indexedDB`・`crypto` を `no-restricted-globals` で禁止する。違反の見本を `tests/fixtures/lint/` に置き、検出できることを確かめるコマンドを作る
  - 完了条件: `pnpm lint` が成功し、`pnpm lint:selftest` が見本の違反をすべて検出する
  - 参照: 設計 3

- [x] **BASE-06** 単体テストの環境（Node とブラウザ）を作る `S` ★（完了 2026-12-21）
  - 依存: BASE-03
  - 内容: Vitest のプロジェクトを2つに分ける。`unit`（Node。domain・scripts）と `browser`（@vitest/browser-playwright。storage・workers・Web Crypto）。fast-check と fake-indexeddb を入れる。domain の行の網羅率90%をしきい値にする
  - 完了条件: `pnpm test` と `pnpm test:browser` が見本のテストで成功し、網羅率のレポートが出る
  - 参照: 設計 12.1

- [x] **BASE-07** 画面テストの環境を作る `S`（完了 2026-12-21）
  - 依存: BASE-03
  - 内容: Playwright（Chromium・WebKit・Firefox、スマートフォンとタブレットの画面サイズ）、@axe-core/playwright。`vite preview` を起動して試す
  - 完了条件: `pnpm e2e` でトップ画面の表示テストが3エンジンで成功する
  - 参照: 設計 12.1

- [x] **BASE-08** `pnpm verify` と CI を作る `M`（完了 2026-12-21）
  - 依存: BASE-05, BASE-06, BASE-07
  - 内容: `verify` ＝ lint → typecheck → test → test:browser → build → size。size-limit で画面の JS（最初に読むもの）を圧縮後150KB以下にする。GitHub Actions: PR ごとに verify と e2e（Chromium）、main へのマージ後に3エンジン。pnpm のキャッシュ
  - 完了条件: `pnpm verify` がローカルで成功し、PR で CI が緑になる
  - 参照: 設計 11.1

- [x] **BASE-09** 実機用の HTTPS 開発サーバー `S`（完了 2026-12-21）
  - 依存: BASE-03
  - 内容: @vitejs/plugin-basic-ssl で `pnpm dev:https`。LAN の実機から開く手順と、マイク・`crypto.subtle`・`randomUUID` に安全なコンテキストが要ることを `docs/dev/device-testing.md` に書く
  - 完了条件: `pnpm dev:https` が起動し、`https://<PC の IP>:5173` で画面を返す
  - 参照: 仕様 3.1

- [x] **BASE-10** 作業規約とエージェント向けの説明を置く `S`（完了 2026-12-21）
  - 依存: BASE-08
  - 内容: `CLAUDE.md`（§0 の要約: 次のタスクの選び方、完了の定義、domain にブラウザ API を書かないなどの禁止事項、よく使うコマンド）、`CONTRIBUTING.md`（ブランチ名・Conventional Commits・PR テンプレート）、`docs/adr/0000-template.md` と `0001-tech-stack.md`（§3 を記録）、`scripts/plan-check.mjs`（本書の ID の重複・存在しない依存・循環を検査）と CI への組み込み
  - 完了条件: `pnpm plan:check` が成功する
  - 参照: §0

### M1 技術検証

- [x] **TV-01** witcore のポート・フェイク・契約テストを作る `M`（完了 2026-12-21）
  - 依存: BASE-06
  - 内容: 設計 8 の型（SpeechEngine・SpeechSegment・Embedder・ScoringConfig・Candidate・Ranked・rank）を `src/domain/ports/witcore.ts` に写す。フェイクは3つ: FakeEmbedder（文字 n-gram のハッシュで384次元・決定的）、referenceRank（重み付きの和・groupBy・perGroup・total・seed による同点の決着）、ScriptedSpeechEngine（台本どおりに onSegment を呼ぶ）。どの実装にも同じテストをかける契約テスト `tests/contract/witcore.contract.ts`。witcore への要望（モデルの塊ごとのハッシュ、seed 付き乱数の扱い、Node で埋め込みを動かす方法）を `docs/witcore-requests.md` に書く
  - 完了条件: `pnpm test tests/contract` が成功する
  - 参照: 設計 8、仕様 3.4、§3.3(2)

- [x] **DOM-01** 基本の型を作り、事実の型を凍結する `M` ★（完了 2026-12-21）
  - 依存: BASE-04, BASE-06
  - 内容: 設計 4.1 の Role・Phase・Regulation・Player・Fact・FactEntry・Knowledge・Board。PlayerId・FactId はブランド型。GAP-09 の補い（`phase`・`nonCo`、relation の `question`・`answer`、GM の秘匿ログの型 `NightAction`）。陣営の判定と役職数の集計。決めた型を ADR-0002 に書く
  - 完了条件: `pnpm typecheck` と `pnpm test src/domain/types` が成功する（型テストは `expectTypeOf`）
  - 参照: 設計 4.1・4.2、仕様 5.1、GAP-09

- [x] **DOM-02** 事実ログ（追加だけ・取り消し・確認待ち）`S` ★（完了 2026-12-21）
  - 依存: DOM-01
  - 内容: append、retract（取り消しの事実を足す）、confirm・reject（確認待ち → 確定・却下）、reassignSpeaker（取り消し＋新しい話者の事実）、確定済みだけを返す関数。すべて純粋関数
  - 完了条件: `pnpm test src/domain/board` が成功する
  - 参照: 設計 4、仕様 4.3

- [x] **DOM-03** 盤面の畳み込み `M` ★（完了 2026-12-21）
  - 依存: DOM-02
  - 内容: 確定した事実 → Board（生死・死因・死亡日、CO と撤回、占い・霊能の結果表、護衛の申告、日ごとの投票の宣言と実際・決選、関係グラフ、発言回数・言及回数・意見を変えた回数）。1件ずつの増分更新と全体の作り直しが一致することを fast-check で確かめる
  - 完了条件: `pnpm test src/domain/board` が成功する（性質テストを含む）
  - 参照: 設計 4.1、仕様 5.1

- [x] **RULE-01** レギュレーションの検証・勝敗・吊り数 `S`（完了 2026-12-21）
  - 依存: DOM-01
  - 内容: 役職数の合計と人数の一致などの検証、勝敗（人狼が0なら村、人狼が人間以上なら人狼。狂人は人間として数える）、残りの吊り数、最終日の判定（C-10 の前提）
  - 完了条件: `pnpm test src/domain/rules` が成功する
  - 参照: 設計 3（rules）、仕様 5.3 の C-10

- [x] **INF-01** オラクル（素朴な全列挙）を作る `M` ★（完了 2026-12-21）
  - 依存: DOM-03, RULE-01
  - 内容: 役職の割り当てを一つずつ全部作り、仕様 5.4 の捨てる条件（自分の役職と私的情報／本物の占い・霊能の結果は正しい／襲撃された人は人狼でない／ゲームが続いている／村人陣営は騙らない（設定で弱められる））で絞って、人狼度・CO 者の真贋・内訳数を出す。倍率の範囲を `multiplierScope: 'wolves' | 'wolfSide'` で切り替えられるようにする（GAP-10）。8人以下専用で、テストの正解として使う
  - 完了条件: `pnpm test src/domain/inference/oracle` が成功する（手で数えられる小さな村の例を10件以上）
  - 参照: 仕様 5.4、設計 12.1

- [x] **INF-02** 高速な列挙（設計 6.1）`L` ★（完了 2026-12-21）
  - 依存: INF-01
  - 内容: 人狼の組 W の列挙（15人まで Uint16 のビットマスク）、早い段階での除外、役職ごとの本物の選び方、狂人の選び方と villagersNeverLie、確定情報との照合、残りの多項係数 N(W,h)、対数のままの合計（log-sum-exp）。結果はオラクルと同じ形。型付き配列で持ち、オブジェクトを大量に作らない
  - 完了条件: `pnpm test src/domain/inference` が成功する
  - 参照: 設計 6.1・6.2・6.4・11.2

- [x] **INF-03** オラクルとの一致を性質テストで確かめる `M`（完了 2026-12-21）
  - 依存: INF-02
  - 内容: fast-check で5・6人村のレギュレーションと矛盾しない事実の列を作り、確率の差が0.001以下で内訳数が一致することを確かめる（7・8人は少なめの回数）。内訳が0件のときも一致すること
  - 完了条件: `pnpm test src/domain/inference/equivalence` が成功する（各1,000ケース以上）
  - 参照: 設計 12.1（推理の正解テスト）

- [x] **INF-04** 推理のベンチマーク `S`（完了 2026-12-21）
  - 依存: INF-02
  - 内容: tinybench で9・12・15人村の重いケース（占い3CO・霊能2CO・騎士2CO など）を測り、JSON に出す。基準値 `docs/perf/baseline.json` より20%以上遅くなったら失敗にする
  - 完了条件: `pnpm bench:inference` が結果を出し、開発機で15人村が300ms以内
  - 参照: 設計 6.4・11.1

- [x] **WRK-01** Worker の基盤（Comlink）`S`（完了 2026-12-21）
  - 依存: BASE-07
  - 内容: 型付きの包み（`createWorkerClient<T>()`）、起動と終了、例外の受け渡し、取り消し（世代番号で古い結果を捨てる）、型付き配列の transfer。Vite のモジュール Worker で作る
  - 完了条件: `pnpm e2e tests/e2e/worker-ping.spec.ts` が3エンジンで成功する
  - 参照: 設計 2.2

- [x] **TV-02** 実機の計測ページ `M`（完了 2026-12-21）
  - 依存: TV-01, INF-04, WRK-01
  - 内容: 本番に含めない別の入口 `bench.html`。Worker 上の列挙時間（9・12・15人村）、埋め込みの速さ（フェイク。TV-05 の後は本物）、端末の情報（deviceMemory・hardwareConcurrency・crossOriginIsolated）を表示し、JSON を書き出す
  - 完了条件: `pnpm e2e tests/e2e/bench-page.spec.ts` が成功し、`pnpm dev:https` で実機から開ける
  - 参照: 仕様 11

- [x] **TV-03** 配信ヘッダーの試作（CSP・COOP/COEP・CORP）`M`（完了 2026-12-21）
  - 依存: BASE-08
  - 内容: `vite preview` に CSP（`default-src 'self'`、`connect-src 'self' <モデル配信元>`、`worker-src 'self' blob:`、`script-src 'self' 'wasm-unsafe-eval'`）、`Permissions-Policy: microphone=(self)`、COOP/COEP（require-corp）を付け、`crossOriginIsolated === true`、CSP 違反がないこと、SharedArrayBuffer が使えることを確かめる。モデル配信元に要る CORS・CORP を `docs/hosting.md` に書く
  - 完了条件: `pnpm e2e tests/e2e/headers.spec.ts` が成功する
  - 参照: 設計 11.4、仕様 10、§3.4

- [ ] **TV-04** 👤 実機での計測（推理とヘッダー）`M`
  - 依存: TV-02, TV-03, BASE-09
  - 内容: iPhone・Android（メモリ4GB級を含む）・iPad で各1機種以上、TV-02 のページを LAN の HTTPS で開いて計測する。結果を `docs/perf/devices-YYYYMMDD.json` と `docs/tv-report.md` に残す
  - 完了条件: 3機種以上の結果が記録されている
  - 参照: 仕様 11、設計 6.4

#### 外部: 共通ライブラリ witcore（別リポジトリ。追跡だけ）

設計 12.2 では witcore の初版づくりは技術検証の作業だが、作業そのものは別のリポジトリで行う（DEC-15）。ここでは、このリポジトリの作業を止めるかどうかを判断するために進み具合だけを追う。完了を確かめたら、根拠（PR や公開された版）を §9 に書いてチェックを付ける。

- [ ] **EXT-01** 🔗 witcore のリポジトリと担当を決める `S`
  - 依存: なし
  - 内容: DEC-15 を決める（リポジトリ、担当、寄り添いノートとの分担）。TV-01 の契約テストと `docs/witcore-requests.md` を渡す
  - 完了条件: witcore のリポジトリがあり、担当と計画の置き場所が §9 に記録されている
  - 参照: 仕様 3.4、設計 8・12.2

- [ ] **EXT-02** 🔗 witcore/scoring（rank・理由タグ・シード付き乱数）`S`
  - 依存: EXT-01
  - 完了条件: witcore 側で該当の変更がマージされ、TV-01 の契約テストの scoring 部分が witcore の CI で通っている
  - 参照: 設計 8、仕様 3.4

- [ ] **EXT-03** 🔗 witcore/embed（モデルの選定・量子化・端末への保存）`M`
  - 依存: EXT-01
  - 内容: 埋め込みモデルと次元数（DEC-02）を決める
  - 完了条件: witcore 側で該当の変更がマージされ、モデルの版とサイズ（テキストのソロで150MB以下）が記録されている
  - 参照: 仕様 3.2、設計 8・11.1

- [ ] **EXT-04** 🔗 witcore/speech（発話区間の検出、端末内認識と小型 Whisper の切り替え）`M`
  - 依存: EXT-01
  - 完了条件: witcore 側で該当の変更がマージされ、TV-01 の契約テストの speech 部分が witcore の CI で通っている
  - 参照: 仕様 3.2・3.4、設計 8

- [ ] **EXT-05** 🔗 モデルの配信（ドメイン、塊ごとのハッシュ、CORS と CORP）`S`
  - 依存: EXT-01
  - 内容: DEC-03 を決め、§3.3(2) の塊ごとの検査と §3.4 のヘッダーを満たす
  - 完了条件: モデルの URL から取得でき、ヘッダーが `docs/hosting.md` の要件を満たしている
  - 参照: 設計 8・11.4

- [ ] **EXT-06** 🔗 witcore 1.0.0 の公開 `S`
  - 依存: EXT-02, EXT-03, EXT-04, EXT-05
  - 内容: GitHub Packages での公開。公開前に人狼と寄り添いノートの両方の評価セットを回す（仕様 3.4）
  - 完了条件: `pnpm view @withub-project/witcore@1.0.0 version` が 1.0.0 を返す
  - 参照: 仕様 3.4

#### 技術検証の続き

- [ ] **TV-05** 🔗 witcore の初版を取り込む `M`
  - 依存: TV-01, EXT-06
  - 外部: GitHub Packages の読み取り権限（👤 トークンかパッケージのアクセス設定）
  - 内容: `"@withub-project/witcore": "1.0.0"`。ポートを本物の型の再輸出に差し替え、契約テストを本物にもかける。CI に `NODE_AUTH_TOKEN`（packages: read）を入れる。公開されるまではフェイクで開発を続ける
  - 完了条件: `pnpm test tests/contract` が本物の実装で成功し、CI で install が通る
  - 参照: 設計 8、仕様 3.4

- [ ] **TV-06** 👤 埋め込み・音声認識の実機計測 `M`
  - 依存: TV-05, TV-04
  - 内容: 実機で、埋め込み1文の時間、想定場面140文を初めて埋め込む時間、モデルの読み込み時間とメモリ、音声認識の方式（端末内／小型 Whisper）ごとの遅延と少量での CER、シングルとマルチスレッドの差、1時間の電池消費（手順は `docs/perf/battery-protocol.md`）を測る
  - 完了条件: `docs/tv-report.md` に記録がある
  - 参照: 仕様 11、設計 11.1

- [ ] **GATE-0** 👤 技術検証ゲート `S`
  - 依存: TV-04, TV-06, INF-03
  - 内容: 応答0.8秒・推理300ms・電池の目標に収まる見込みかを判定し、DEC-13（埋め込みをどこで作るか）、DEC-14（COOP/COEP）、メモリの少ない端末の扱いを決める
  - 完了条件: `docs/gates/G0.md` に判定（合格、または条件付き合格と条件）と日付がある
  - 参照: 仕様 11（ロードマップ）

### M2 Phase 1（ソロ）

#### 配信データ（CNT）

- [x] **CNT-01** 配信データの型とスキーマ、コード上の名前の対応表 `M`（完了 2026-12-21）
  - 依存: DOM-01
  - 内容: 型は `src/domain/content/types.ts`、Valibot のスキーマは `src/app/content/schema.ts`（型と一致することを型テストで保証する）。対象は advices・cpuLines・personalities・characters・regulations・rules・dictionaries・classifier・manifest。各ファイルに `schemaVersion`・`contentVersion`・`draft` を持たせる。日本語の値とコード名の対応（付録A）を一か所にまとめる
  - 完了条件: `pnpm test src/app/content/schema` が成功する（正しい例と誤った例）
  - 参照: 設計 1.1-6・3

- [x] **CNT-02** 変換の仕組み（content:build・content:check・manifest）`M`（完了 2026-12-21）
  - 依存: CNT-01, BASE-01
  - 内容: `scripts/content/build.ts`（tsx と read-excel-file）。`pnpm content:build` で `content-src/*.xlsx` → `content/*.json` と `content/manifest.json`（kind・version・path・sha256・bytes・draft）。`pnpm content:check` は作り直して差分がないこととハッシュの一致を検査する（CI に追加）。監修の状況（監修者・承認日が空の行数）を表示し、`--release` では draft や未監修の行があれば失敗にする。ビルド時に `content/` を成果物へコピーする
  - 完了条件: `pnpm content:check` が成功する（変換器がまだ空でも）
  - 参照: 設計 1.1-6・11.3

- [x] **CNT-03** 発言アドバイスを変換する `M`（完了 2026-12-21）
  - 依存: CNT-02
  - 内容: 空行を飛ばす（999行中603行）。型（3）・対象役職（7）・フェーズ（6 → stage）・対象レベル（3）・状況 ID と状況タグ（67。1対1）・想定場面（「／」で分け、状況ごとに1回だけ持つ）・差し込み欄（59種。本文と一致）・差し込みなしの文・使わない条件（15種を `requireSelfRole`・`excludeSelfRoles`・`hideIfUnfilled` に構造化。付録B.1）。知らない値は行番号つきで失敗にする。（状況×型×レベル）がちょうど1文であることも検査する
  - 完了条件: `pnpm content:build` で603文・67状況・140場面文が出て、`pnpm test scripts/content/advices` が成功する
  - 参照: 設計 7.2、仕様 5.6・9

- [x] **CNT-04** CPU セリフを変換する `M`（完了 2026-12-21）
  - 依存: CNT-02
  - 内容: 性別（兼用・男性・女性）、性格（4）、カテゴリ（24）、状況タグ（299）、使える役職（9種を `trueRoles`・`actingAs`・`fakeOnly`・`notActingAs` に構造化。付録B.2）、セット ID、差し込み欄（6種）、版（v1・v2）。セットごとに「1カテゴリ・1状況タグ・1使える役職」と「（性格×性別）でちょうど1文」を検査する。出力はセット単位（セット ID → 性格×性別の文）
  - 完了条件: `pnpm content:build` で300セット・1,480文が出て、`pnpm test scripts/content/cpu-lines` が成功する
  - 参照: 設計 7.3、仕様 6.5

- [x] **CNT-05** 性格の数値を配信データにする `S`（完了 2026-12-21）
  - 依存: CNT-02
  - 内容: シート「性格の言い回し」から `personalities.v1.json` を作る。発言確率（穏やか0.5・強気0.6・慎重0.4・おしゃべり0.8）、疑いのしきい値（40%・25%・40%かつ根拠2つ以上・30%）、人狼のときの占い騙り率（20・60・30・40%）、狂人のとき（50・80・50・70%）、意見の変えやすさ（文章を仮の数値に。調整の対象）、読み上げの声の目安、色、一人称と呼び方（表示用）。付録B.3
  - 完了条件: `pnpm test scripts/content/personalities` が成功する
  - 参照: セリフライブラリ「性格の言い回し」、設計 7.3

- [x] **CNT-06** キャラクター名簿と肖像 `M`（完了 2026-12-21）
  - 依存: CNT-02
  - 内容: `characters.v1.json`（12名: id・表示名（カナ）・ローマ字・性別・性格・副題（Gentle など）・肖像・色）。sharp で合成画像から12枚を切り出し（座標は `scripts/assets/crop-table.json`）、WebP の256px・512px を `public/characters/` に置く。ユウマ・アリスは chatty（GAP-02）。個別の原画が届いたら差し替える
  - 完了条件: `pnpm assets:characters` で12枚ができ、`pnpm test scripts/content/characters`（男女6名ずつ、性格3・3・4・2）が成功する
  - 参照: §2.3

- [x] **CNT-07** レギュレーションのプリセット `S`（完了 2026-12-21）
  - 依存: CNT-02, RULE-01
  - 内容: `regulations.v1.json`。ソロの5〜12人村、9人村（人狼2・占い師・霊能者・騎士・狂人・村人3。初期値）、12人村（人狼3・占い師・霊能者・騎士・狂人・村人5）、15人村（リアル支援用）。初日占い・初日襲撃・連続ガード・決選の同数の扱い・villagersNeverLie。9・12人以外は仮案で draft にする（DEC-08。監修は REL-03）
  - 完了条件: `pnpm test scripts/content/regulations`（全プリセットが RULE-01 の検証を通る）が成功する
  - 参照: 仕様 6.2・11.2

- [x] **CNT-08** 推理とアドバイスの設定値 `S`（完了 2026-12-21）
  - 依存: CNT-02
  - 内容: `rules.v1.json`。矛盾ルール C-01〜C-10 のレギュレーション別の有効・無効、特徴の倍率の初期値（仕様 5.4 の7項目）、ラインの辺の重み（庇い＋1・同調＋0.5・同じ投票先＋0.5・疑い−1）、確信度のしきい値（自動確定0.9・分類0.5）、表示の丸め（5%）、アドバイスの採点の重み（設計 7.2）。すべて仮の値で draft
  - 完了条件: `pnpm test scripts/content/rules` が成功する
  - 参照: 仕様 5.3・5.4・5.5、設計 7.2

- [x] **CNT-09** 言い換え辞書 `S`（完了 2026-12-21）
  - 依存: CNT-02
  - 内容: `content-src/dictionaries.xlsx` を正にして `dictionaries.v1.json` を作る。言い換え（占い→占い師、人外→人狼陣営、黒出し→黒判定など、仕様 4・設計 7.1 の例と追加分）、役職名の別名、白黒・投票の言い回し。draft（監修は REL-03）
  - 完了条件: `pnpm test scripts/content/dictionaries` が成功する
  - 参照: 仕様 4、設計 7.1

- [x] **CNT-10** 発言分類の初期データ `S`（完了 2026-12-21）
  - 依存: CNT-04, NLU-03
  - 内容: CPU セリフ1,480文を NLU-03 の対応表で分類ラベル付きの例文にする（差し込み欄は仮の名前で埋める）。アドバイス本文の「」内の発話例も加える。学習用と確認用（held-out）に分けて `eval/datasets/utterances.seed.jsonl` に置く
  - 完了条件: `pnpm eval:dataset` が件数と分類ごとの分布を出す
  - 参照: 仕様 5.2

#### ルールと GM

- [x] **RULE-02** 段階の遷移、投票と夜の解決 `M`（完了 2026-12-21）
  - 依存: RULE-01, DOM-03
  - 内容: 設計 4.2 の表を純粋な reducer にする。投票の集計（最多が1人なら処刑、同数なら決選、決選も同数ならレギュレーションに従い処刑なし）、襲撃と護衛（護衛が成功すれば平和な朝）、連続ガードの制限、初日の設定、勝敗の判定は処刑の後と朝の発表の後。遷移は `phase` の事実として記録する
  - 完了条件: `pnpm test src/domain/rules` が成功する（遷移表の全行）
  - 参照: 設計 4.2、仕様 6.1

- [x] **GM-01** シード付き乱数 `S`（完了 2026-12-21）
  - 依存: DOM-01
  - 内容: domain に `Rng` のポートと系列の派生（`derive(seed, 用途, ...キー)`。配役／CPU・日・ラウンド／同点の決着）。実装は `src/app/shared/rng.ts`（pure-rand。版は完全に固定）、シードは `crypto.getRandomValues`。ゴールデン値テスト（決まったシードの最初の100値）
  - 完了条件: `pnpm test src/app/shared/rng` と `pnpm test src/domain/gm/rng` が成功する
  - 参照: 仕様 6.4・10、§3.3(3)

- [x] **GM-02** 配役と初日の夜 `M`（完了 2026-12-21）
  - 依存: GM-01, RULE-02
  - 内容: Rng での配役（自分の役職の指定に対応）、人狼は仲間を知る、初日占い（random-white・free・none）、各プレイヤーの Knowledge。秘匿情報は GM の状態として返し、公開事実と分ける
  - 完了条件: `pnpm test src/domain/gm/deal` が成功する（同じシードで同じ配役、役職数がレギュレーションどおり）
  - 参照: 仕様 6.1・6.2、設計 4.2

- [x] **GM-03** ソロの進行エンジン `L`（完了 2026-12-21）
  - 依存: GM-02
  - 内容: 朝の発表 → 昼の議論（3〜8ラウンドまたは制限時間）→ 投票 →（決選）→ 処刑 → 夜の行動の収集 → 襲撃と護衛の解決 → 朝 … を、あなたの発言・投票・夜の行動の入力で止まる状態機械にする。CPU の判断は関数として引数で受ける。勝敗が決まれば ended
  - 完了条件: `pnpm test src/domain/gm` が成功する（ランダムに動く仮の CPU で1,000ゲームが必ず終わる）
  - 参照: 仕様 6.1、設計 4.2・5.2

- [x] **GM-04** 再現性テスト `S`（完了 2026-12-21）
  - 依存: GM-03, CPU-13
  - 内容: 記録した事実の列とシードと各版（エンジン・配信データ・witcore）から、推理・CPU の行動とセリフが完全に一致することを確かめる。正解ファイルは `tests/replay/*.json`。ADV-07 でアドバイスも加える
  - 完了条件: `pnpm test tests/replay` が成功する
  - 参照: 設計 12.1、仕様 10

#### 推理（INF の続き）

- [x] **INF-05** 重み付け（設計 6.2）`M` ★（完了 2026-12-21）
  - 依存: INF-02, CNT-01
  - 内容: 盤面から特徴 f_jk（仕様 5.4 の7項目＋確黒とのライン）を数え、L_j を計算して組 W の重みに入れる（DEC-07）。CO 者の真贋、確白・確黒、各人の根拠1行（倍率への影響が最も大きい特徴）、5%刻みの丸め、初日の「情報不足」。倍率は引数（rules.v1.json の値）で受ける
  - 完了条件: `pnpm test src/domain/inference/weights` が成功し、INF-03 の性質テストを重み付きにしても一致する
  - 参照: 設計 6.2、仕様 5.4・5.7

- [x] **INF-06** 増分更新 `M` ★（完了 2026-12-21）
  - 依存: INF-05
  - 内容: 組 W ごとの合否のビット列、新しい事実に関わる条件だけの再確認、CO の増加と取り消しのときは全体を数え直す、特徴が変わったときは L_j だけを更新する（設計 6.3）。全体の計算との一致を性質テストで確かめる
  - 完了条件: `pnpm test src/domain/inference/incremental` が成功し、`pnpm bench:inference` で増分更新が全体計算の5分の1以下の時間
  - 参照: 設計 6.3

- [x] **INF-07** 内訳が0件のときの入力誤りの候補 `S`（完了 2026-12-21）
  - 依存: INF-02
  - 内容: 最後に確定した事実から順に外し、内訳が残るものを探して「この事実を確認してください」を返す
  - 完了条件: `pnpm test src/domain/inference/zero` が成功する
  - 参照: 設計 6.5、仕様 5.7

- [x] **INF-08** 矛盾検知 C-01〜C-10 `M`（完了 2026-12-21）
  - 依存: INF-02, RULE-01, CNT-01
  - 内容: 各ルールを `(board, regulation, config) => Finding[]`（種別は確定・注意、表示文つき）にし、レギュレーション別の有効・無効を設定から読む。列挙で内訳が残らない組み合わせからも「確定」の矛盾を導く
  - 完了条件: `pnpm test src/domain/inference/contradictions` が成功する（ルールごとに成り立つ例と成り立たない例）
  - 参照: 仕様 5.3、設計 6.5

- [x] **INF-09** ライン分析 `S`（完了 2026-12-21）
  - 依存: INF-05
  - 内容: 関係グラフの辺の重みを二人ずつ合計して上位3組を返す。確黒とのラインを L_j の特徴にする
  - 完了条件: `pnpm test src/domain/inference/lines` が成功する
  - 参照: 仕様 5.5、設計 6.5

#### 発言の理解（NLU）

- [x] **NLU-01** 表記の正規化と名前の照合 `M`（完了 2026-12-21）
  - 依存: DOM-01, CNT-01
  - 内容: NFKC、ひらがな・カタカナの寄せ、長音と空白の正規化、辞書（CNT-09 の形式）での言い換え、プレイヤー名と読みの照合（編集距離1まで）
  - 完了条件: `pnpm test src/domain/utterance/normalize` が成功する（表で50例以上）
  - 参照: 設計 7.1-1、仕様 4

- [x] **NLU-02** 宣言の抽出（正規表現）`M`（完了 2026-12-21）
  - 依存: NLU-01
  - 内容: CO・CO 撤回・占いと霊能の結果・護衛先・投票先の宣言・非 CO 宣言を型で取り出し、確信度0.95の事実の候補にする
  - 完了条件: `pnpm test src/domain/utterance/extract` が成功する（言い回しの表で100例以上）
  - 参照: 設計 7.1-2、仕様 5.2

- [x] **NLU-03** 分類項目と、セリフのカテゴリとの対応表 `S`（完了 2026-12-21）
  - 依存: DOM-01, CNT-04
  - 内容: 仕様 5.2 の分類（宣言7・対人6・進行3・考察3・その他3）を `UtteranceCategory` にする。セリフの24カテゴリからの対応（カテゴリの既定＋状況タグ単位の上書き。例: 役職 CO の「CO撤回」→ CO 撤回、結果報告の「霊能白」→ 霊能結果報告、朝の反応・処刑反応・勝敗 → 雑談・その他）。全300セットに対応先があることをテストする（GAP-08）
  - 完了条件: `pnpm test src/domain/utterance/categories` が成功する
  - 参照: 仕様 5.2

- [x] **NLU-04** 分類器 `M`（完了 2026-12-21）
  - 依存: NLU-03, TV-01
  - 内容: Classifier のインターフェース。(1) 規則ベースの基準の実装（キーワードと型。埋め込みなしで動き、モデルの読み込み中やメモリの少ない端末で使う）、(2) 埋め込み＋線形層（重みは classifier.v1.json）。確信度0.5未満は「その他」
  - 完了条件: `pnpm test src/domain/utterance/classify` が成功する（フェイクの埋め込みで）
  - 参照: 設計 7.1-3、仕様 5.2・5.7

- [x] **NLU-05** 対象の結びつけと事実への変換 `M`（完了 2026-12-21）
  - 依存: NLU-02, NLU-04, DOM-02
  - 内容: 対人の発言の対象（文中の名前 → ソロのスワイプの相手 → 直前の発言者）、relation の事実、確信度0.9以上は確定・それ未満は確認待ち、確信度が低いときの確認文（「これは〇〇への疑いですか？」）の候補
  - 完了条件: `pnpm test src/domain/utterance` が成功する
  - 参照: 設計 7.1-4、仕様 4.3・6.3

- [ ] **NLU-06** 分類層の学習と評価 `M`
  - 依存: NLU-04, CNT-10, TV-05
  - 内容: 本物の埋め込みで、CNT-10 のデータから線形層を学習する `scripts/train-classifier.ts`。確認用データでの正解率と混同行列を `eval/reports/` に置き、classifier.v1.json を出す
  - 完了条件: `pnpm train:classifier` が成功し、正解率が記録される（目標値は GATE-1 で決める）
  - 参照: 仕様 5.2・11.1（あなたの発言の理解率）

#### CPU

- [x] **CPU-01** CPU の知識と見立て `M` ★（完了 2026-12-21）
  - 依存: INF-06, GM-02
  - 内容: CPU ごとの Knowledge。共有の列挙結果から、CPU ごとに「自分だけが知る情報で捨てる組」と L_j だけを変えて見立てを作る（設計 6.4）。人狼の CPU は、本当の見立てと「仲間を知らない村人としての見立て」の両方を持つ
  - 完了条件: `pnpm test src/domain/cpu/view` が成功し、`pnpm bench:cpu` で9人村8体分が開発機で200ms以内
  - 参照: 仕様 6.4、設計 6.4・7.3

- [x] **CPU-02** 役職ごとの行動方針 `M` ★（完了 2026-12-21）
  - 依存: CPU-01, CNT-05
  - 内容: 仕様 6.4 の表のとおり。投票、夜の行動（占い: グレーで人狼度が高いか見立てが割れている人／護衛: 本物らしい占い師か確白、連続ガードの制限／襲撃: 人狼全員の希望点の合計）、CO の方針（占い師は初日、霊能者は対抗か黒が出たら、騎士は吊られそうなときだけ、人狼・狂人は性格の騙り率）、狂人の偽の結果（村人らしい人に黒、人狼らしい人に白）。性格の数値は引数で受ける
  - 完了条件: `pnpm test src/domain/cpu/policy` が成功する（役職×場面の表）
  - 参照: 仕様 6.4、設計 7.3

- [x] **CPU-03** 発言の意図（CpuIntent）`M` ★（完了 2026-12-21）
  - 依存: CPU-02, NLU-03
  - 内容: 話すか（性格の発言確率＋優先度）、何を言うか（分類の候補と仕様 6.5 の優先順）、誰に言うか（性格のしきい値。慎重は根拠2つ以上。人狼は仲間を外す）、名指しされたら必ず答える、CPU からあなたへの質問と「答えないと疑いが少し上がる」
  - 完了条件: `pnpm test src/domain/cpu/intent` が成功する
  - 参照: 設計 7.3、仕様 6.5

- [x] **CPU-04** 状況判定の仕組みとタグの網羅検査 `M` ★（完了 2026-12-21）
  - 依存: CPU-03, CNT-04
  - 内容: セット ID → 判定関数の登録表（`src/domain/cpu/situations/`）。判定は（盤面・見立て・意図・直近の出来事）→ 当てはまるかと強さ。登録されていないセットを数えるコマンド `pnpm situations:coverage` と、カテゴリごとの既定のセット（例:「疑われたとき（基本）」「通常の投票宣言」）での穴埋め。CPU-16 の時点で未登録0件を必須にする
  - 完了条件: `pnpm test src/domain/cpu/situations` が成功し、`pnpm situations:coverage` がカテゴリごとの未登録数を出す
  - 参照: §2.2、設計 7.3

- [x] **CPU-05** 状況判定① 朝の反応・処刑反応・勝敗・遺言（38セット）`M`（完了 2026-12-21）
  - 依存: CPU-04
  - 内容: 朝の発表・処刑・決着の事実から判定する
  - 完了条件: `pnpm situations:coverage --category 朝の反応,処刑反応,勝敗,遺言` の未登録が0件で、`pnpm test src/domain/cpu/situations` が成功する
  - 参照: 付録B.2

- [x] **CPU-06** 状況判定② 役職 CO・結果報告（32セット）`M`（完了 2026-12-21）
  - 依存: CPU-04
  - 内容: 騙りの CO と結果（「使える役職」の構造化に従う）を含む
  - 完了条件: `pnpm situations:coverage --category 役職CO,結果報告` の未登録が0件で、テストが成功する
  - 参照: 付録B.2

- [x] **CPU-07** 状況判定③ 投票宣言・進行提案・占い先希望（28セット）`M`（完了 2026-12-21）
  - 依存: CPU-04
  - 完了条件: `pnpm situations:coverage --category 投票宣言,進行提案,占い先希望` の未登録が0件で、テストが成功する
  - 参照: 付録B.2

- [x] **CPU-08** 状況判定④ 疑い・庇い・同調（53セット）`L`（完了 2026-12-21）
  - 依存: CPU-04, INF-09
  - 内容: 疑いの理由のタグ（発言が少ない・意見をころころ変える・黒先を庇う・投票先を直前で変えた・同調ばかりなど）を INF-05 の特徴（根拠）と対応させ、見立ての根拠からセットを選ぶ
  - 完了条件: `pnpm situations:coverage --category 疑い,庇い,同調` の未登録が0件で、テストが成功する
  - 参照: 付録B.2、仕様 5.4

- [x] **CPU-09** 状況判定⑤ 質問・回答・反論（63セット）`L`（完了 2026-12-21）
  - 依存: CPU-04, NLU-05
  - 内容: あなたや他の CPU から向けられた質問と疑い（relation の question・suspect）を手がかりにする
  - 完了条件: `pnpm situations:coverage --category 質問,回答,反論` の未登録が0件で、テストが成功する
  - 参照: 付録B.2

- [x] **CPU-10** 状況判定⑥ 真贋考察・ライン考察・内訳考察・まとめ・意見変更・保留（54セット）`L`（完了 2026-12-21）
  - 依存: CPU-04, INF-08, INF-09
  - 完了条件: `pnpm situations:coverage --category 真贋考察,ライン考察,内訳考察,まとめ,意見変更,保留` の未登録が0件で、テストが成功する
  - 参照: 付録B.2

- [x] **CPU-11** 状況判定⑦ ユーザーへの反応・雑談・反応・パワープレイ（32セット）`M`（完了 2026-12-21）
  - 依存: CPU-04, NLU-05
  - 完了条件: `pnpm situations:coverage --category ユーザーへの反応,雑談・反応,パワープレイ` の未登録が0件で、テストが成功する
  - 参照: 付録B.2

- [x] **CPU-12** セリフの選択と差し込み `M` ★（完了 2026-12-21）
  - 依存: CPU-04, CNT-05
  - 内容: 候補は、意図のカテゴリに属し、判定が成り立ち、使える役職（本当の役職・名乗っている役職・騙りかどうか）に合うセット。判定の強さ・優先度・同じセットを最近使ったかの減点で1つ選び、同点はシード乱数で決める。文は性格×性別で1つに決まる（同じセットに男性・女性の行があれば一方だけが候補）。差し込み（{対象}{対象2}{対象3}{数}{色}{役職}。敬称は本文に含む）。埋め込みは使わない（GAP-06、ADR）
  - 完了条件: `pnpm test src/domain/cpu/lines` が成功する
  - 参照: 設計 7.3、セリフライブラリ「性格の言い回し」

- [x] **CPU-13** 1ラウンドの組み立て `M` ★（完了 2026-12-21）
  - 依存: CPU-12, CPU-05, CPU-06, CPU-07, NLU-05
  - 内容: 各 CPU は0〜1回話す。順番は CO・結果報告 → 名指しされた人の回答 → 疑い・質問 → 同調・まとめ。セリフの中身は意図から事実（co・divine・relation など）にする（自分のセリフを解析し直さない）。名指しされた CPU は次のラウンドで必ず答える
  - 完了条件: `pnpm test src/domain/cpu/round` が成功し、`pnpm bench:cpu` で9人村の1ラウンドが開発機で0.5秒以内
  - 参照: 仕様 6.5、設計 5.2

- [x] **CPU-14** 難易度 `M`（完了 2026-12-21）
  - 依存: CPU-13, INF-09
  - 内容: 初級（確定情報だけ・L_j なし・人狼の CPU は一定の確率でわざと矛盾したセリフを選ぶ）、中級（特徴を使い、性格どおりに騙る）、上級（ライン分析と吊り数も使い、仲間の票を分け、余裕があればパワープレイ）
  - 完了条件: `pnpm test src/domain/cpu/difficulty` が成功する
  - 参照: 仕様 6.6、設計 7.3

- [x] **CPU-15** 自動対戦の仕組み `M` ★（完了 2026-12-21）
  - 依存: GM-03, CPU-13
  - 内容: `eval/selfplay/`。全員を CPU にして N 戦（プリセット×難易度×シード）。指標は、村人陣営の勝率、破綻（進行が止まる・不正な行動・例外）、各日の人狼度の上位に人狼が入る割合、平均日数。JSON と要約を出す
  - 完了条件: `pnpm selfplay --games 100` が破綻0件で終わる
  - 参照: 設計 12.1、仕様 11.1

- [x] **CPU-16** 自動対戦での調整 `L` ★（完了 2026-12-21）
  - 依存: CPU-15, CPU-14, CPU-08, CPU-09, CPU-10, CPU-11
  - 内容: 難易度×主なプリセット（9・12人村。ほかは抜き取り）で各1,000戦し、村人陣営の勝率35〜65%・破綻0件になるまで、倍率と性格の数値の仮の値を調整する。経過を `docs/tuning-log.md` に残す。状況判定の未登録0件も確かめる
  - 完了条件: `pnpm selfplay --games 1000 --preset 9,12 --difficulty all --assert` と `pnpm situations:coverage --assert` が成功する
  - 参照: 設計 12.1

- [x] **CPU-17** 毎晩の自動対戦で会話と戦い方を良くする `M`（完了 2026-12-22）
  - 依存: CPU-16, OPS-02
  - 内容: 利用者の要望への対応。自動対戦を全部の役職構成（8）×難易度（3）に広げ、会話の自然さと戦い方の指標・難易度の強さの比べ・会話の書き出しを足す。1回目の改善として、CPU がラウンドの中で前の人の話を聞いてから話し、場面と食い違う発言・くり返し・質問の重なりを減らし、対抗のいない名乗りを信じ、騙りと人狼の言葉と行動をそろえる。毎晩の手順書を置き、GitHub Actions の自動対戦は週1回の見張りにする（ADR-0024）
  - 完了条件: `pnpm selfplay --games 1000 --preset all --difficulty all --assert` が成功し、直す前と同じシードの比べを `docs/tuning-log.md` に残す
  - 参照: 仕様 6.4〜6.6・11.1、設計 7・12.1

#### 保存と暗号（STO）

- [x] **STO-01** IndexedDB のスキーマ v1 `M`（完了 2026-12-21）
  - 依存: DOM-01, BASE-06
  - 内容: Dexie で作る。DB 名は `village-log`（DEC-05）。設計 9 のストアに `gameSecrets`（暗号文）と `gameKeys`（CryptoKey）を加える。ストアごとの型つきの読み書き
  - 完了条件: `pnpm test:browser src/storage/schema` が3エンジンで成功する
  - 参照: 設計 9、GAP-13・GAP-15

- [x] **STO-02** 秘匿情報の暗号化（SecretVault）`M`（完了 2026-12-21）
  - 依存: STO-01
  - 内容: §3.3(1) のとおりに作る。脅威モデルを ADR-0003 に書く。CryptoKey の保存と読み出しは実ブラウザで確かめる
  - 完了条件: `pnpm test:browser src/storage/secret-vault` が成功する（改ざんや別ゲームへの付け替えで復号に失敗する、終了後は平文になり鍵が消える）
  - 参照: 設計 9・11.4

- [x] **STO-03** ゲームの保存・再開と版の記録 `M`（完了 2026-12-21）
  - 依存: STO-01, DOM-03
  - 内容: 事実は追加だけ、起動時に盤面を作り直す、「続きから」。ゲームごとにアプリ・推理エンジン・配信データ・witcore の版を記録する（再現性のため）
  - 完了条件: `pnpm test:browser src/storage/games` が成功する
  - 参照: 設計 9・10

- [x] **STO-04** 保存期間と永続化 `S`（完了 2026-12-21）
  - 依存: STO-03
  - 内容: 終了から保存期間（初期値90日）を過ぎたゲームを、起動時に全ストアから消す。`navigator.storage.persist()` を求め、通らなければ書き出しを勧める印を立てる。Safari はホーム画面に追加していないと7日で消える場合があるので、その案内文も用意する
  - 完了条件: `pnpm test:browser src/storage/retention` が成功する
  - 参照: 設計 9、仕様 3.3・10

- [x] **STO-05** スキーマ移行のテストの仕組み `S`（完了 2026-12-21）
  - 依存: STO-01
  - 内容: スキーマの版ごとのフィクスチャと `version().upgrade()` のテストの雛形（初版では移行はなく、v2 で使う）
  - 完了条件: `pnpm test:browser src/storage/migrations` が成功する
  - 参照: 設計 9

- [x] **STO-06** 配信データの読み込み・検査・埋め込みのキャッシュ `M`（完了 2026-12-21）
  - 依存: STO-01, CNT-02, TV-01
  - 内容: manifest を読み、SHA-256（`crypto.subtle.digest`）で検査し、Valibot で検証して content ストアに入れる。新しい版は次のゲームから使う。想定場面140文の埋め込みを「モデルの版」と一緒に保存し、版が変われば作り直す（DEC-13 の判断でビルド時の作り置きに替えられる作りにする）
  - 完了条件: `pnpm test:browser src/storage/content` が成功する（ハッシュの不一致とスキーマ違反を拒む）
  - 参照: 設計 9・11.3・11.4

#### Worker とアプリ層

- [x] **WRK-02** brain Worker `M`（完了 2026-12-21）
  - 依存: WRK-01, INF-06, INF-08, INF-09, NLU-05
  - 内容: 発言の分類と抽出、事実の追加、推理（短い間に続いたら最後の1回にまとめる）、前回からの変化だけの通知。設計 5.1 の4〜6に計測点を置く。手入力から推理の更新まで0.3秒以内（仕様 10）
  - 完了条件: `pnpm e2e tests/e2e/brain-worker.spec.ts` が成功し、計測値が出る
  - 参照: 設計 2.2・5.1

- [x] **WRK-03** cpu Worker `M` ★（完了 2026-12-21）
  - 依存: WRK-01, GM-03, CPU-13
  - 内容: CPU の判断（見立て・意図・セリフ・夜の行動）を行う。秘匿状態の正本は持たず、app/solo から各ラウンドで必要な Knowledge を受け取り、共有の列挙結果だけをキャッシュとして持つ（DEC-06、ADR）。CPU の1ラウンドは0.5秒以内、夜の行動は1秒以内。次のラウンドの先読みと、あなたが発言したときの破棄
  - 完了条件: `pnpm e2e tests/e2e/cpu-worker.spec.ts` が成功する（時間の計測を含む）
  - 参照: 設計 2.2・5.2、仕様 10

- [x] **APP-01** app/content（配信データとモデルの準備）`S`（完了 2026-12-21）
  - 依存: STO-06
  - 内容: 起動時の配信データの読み込み・検査・有効化、使っている版を settings に記録、更新の確認。埋め込みモデルの事前読み込みと進み具合の表示（読み込み中は規則ベースの分類で動く）
  - 完了条件: `pnpm test:browser src/app/content` が成功する
  - 参照: 設計 3（app/content）、仕様 3.3

- [x] **APP-02** app/solo `L` ★（完了 2026-12-21）
  - 依存: WRK-02, WRK-03, STO-02, STO-03, APP-01
  - 内容: GM の秘匿状態（本当の役職・CPU の知識・夜の行動・シード）の正本を app/solo の中に閉じ込め、ui には公開の状態だけを Signals で渡し、保存は SecretVault を通す（DEC-06）。設定からのゲーム作成（シードの生成と配役は GM-02 の関数で）、あなたの入力（定型ボタンは事実をそのまま作る。自由入力は brain で分類し、必要なら確認する）、CPU のラウンド（1.5秒おきに1件ずつ、裏で次を先読みし、あなたの発言で先読みを捨てる）、投票と夜、終了時の公開（STO-02）、戦績の更新。状態は Signals で画面に渡す
  - 完了条件: `pnpm test:browser src/app/solo` が成功する（固定シードで1戦を最後まで）
  - 参照: 設計 5.2、F-15〜F-21

- [x] **APP-03** app/review（Phase 1 の範囲）`M`（完了 2026-12-21）
  - 依存: STO-03, STO-02, INF-05
  - 内容: 全員の役職、日ごとの人狼度の推移（あなたの見立てと、公開後の CPU の見立て）、あなたの投票が人狼に当たったか、当たり・外れの要因（推理の根拠から）。定型文での「勝負どころ」は ADV-08（GAP-17）
  - 完了条件: `pnpm test src/app/review` が成功する
  - 参照: 仕様 6.7、F-13

- [x] **APP-04** 推理のスナップショットと戦績 `S`（完了 2026-12-21）
  - 依存: STO-03, WRK-02
  - 内容: 日の終わりと大きな変化のときだけ inferences に保存する。soloStats（役職×難易度の対戦数と勝ち数）
  - 完了条件: `pnpm test:browser src/app/stats` が成功する
  - 参照: 設計 9、F-21

#### 画面（UI）

- [x] **UI-01** デザインの基本と部品 `M`（完了 2026-12-21）
  - 依存: BASE-05
  - 内容: ダークテーマ固定（背景はほぼ黒、文字は暗めの灰、矛盾はオレンジ、アドバイスはライトブルー）、性格の色（DEC-10）、文字はシステムフォント、押せる大きさは48px以上。部品は Button・IconButton・Sheet・Card・Tag・Toast・Dialog・Tabs・Avatar（肖像）。チャットは aria-live。CSS Modules と CSS 変数。部品の見本ページを作る（DEC-01 の既定どおり Preact）
  - 完了条件: `pnpm e2e tests/e2e/components.spec.ts` が成功する（見本の表示と axe の違反0件）
  - 参照: 仕様 8.1

- [x] **UI-02** ルーターとアプリの枠 `S`（完了 2026-12-21）
  - 依存: UI-01
  - 内容: wouter-preact のハッシュルーター（設計 10.1 の9ルート）。戻る操作をしても進行中のゲームは保存済みで「続きから」で戻れる。見つからないページ
  - 完了条件: `pnpm e2e tests/e2e/routes.spec.ts` が成功する
  - 参照: 設計 10.1

- [x] **UI-03** ホーム `S`（完了 2026-12-21）
  - 依存: UI-02, STO-03
  - 内容: 「一人で遊ぶ」「リアルで使う」、続きから、過去の対局、役職ガイド（攻略サイトへのリンクは仮）、大会やツール禁止の卓では使わない旨（仕様 2.1）
  - 完了条件: `pnpm e2e tests/e2e/home.spec.ts` が成功する
  - 参照: 仕様 8、F-03

- [x] **UI-04** ソロの設定 `M`（完了 2026-12-21）
  - 依存: UI-02, CNT-06, CNT-07
  - 内容: プリセットか手動の役職構成、自分の役職（おまかせ・指定）、難易度、議論の長さ（3〜8ラウンドか制限時間）、対戦・練習、CPU（キャラクターを選ぶ。DEC-09）、読み上げ（Phase 3 までは出さない）
  - 完了条件: `pnpm e2e tests/e2e/solo-setup.spec.ts` が成功する
  - 参照: 仕様 6.2、F-01・F-03・F-15

- [x] **UI-05** ソロの対戦画面 `L` ★（完了 2026-12-21）
  - 依存: UI-04, APP-02
  - 内容: 上は日目・フェーズ・自分の役職（ソロは表示してよい。仕様 2.2）。中はチャット（肖像・名前・性格の色。1.5秒おき）。下は定型ボタン（CO、結果報告、「〇〇を疑う」「〇〇に質問」、投票先の宣言。対象はプレイヤーをタップ）、自由入力（確信度が低ければ確認ボタン）、「次へ」「投票へ」。練習モードでは推理を表示する（アドバイスは ADV-08）
  - 完了条件: `pnpm e2e tests/e2e/solo-play.spec.ts` が成功する
  - 参照: 仕様 6.3・8、F-19

- [x] **UI-06** 投票と夜の行動 `M` ★（完了 2026-12-21）
  - 依存: UI-05
  - 内容: 生存者から対象を選ぶ。投票の後に全員の投票先を発表する。人狼のときは仲間の希望先を表示する
  - 完了条件: `pnpm e2e tests/e2e/solo-vote-night.spec.ts` が成功する
  - 参照: 仕様 6.3・8、F-20

- [x] **UI-07** 盤面 `M`（完了 2026-12-21）
  - 依存: UI-05
  - 内容: CO 表（F-08）、生死一覧、人狼度（「推定」と明記・5%刻み・根拠1行・確白と確黒は「確定」）とライン候補（F-10）、矛盾の一覧（F-09）。ソロの対戦モードでは人狼度と矛盾を出さず、自分で付けるメモ欄にする。プレイ画面と左右のスワイプで行き来する
  - 完了条件: `pnpm e2e tests/e2e/board.spec.ts` が成功する
  - 参照: 仕様 2.1・5.4・8

- [x] **UI-08** ログ `S`（完了 2026-12-21）
  - 依存: UI-05
  - 内容: `[日目・時刻] 名前：発言` とタグ、タグの修正・削除、プレイヤーでの絞り込み
  - 完了条件: `pnpm e2e tests/e2e/log.spec.ts` が成功する
  - 参照: 仕様 4.2・8

- [x] **UI-09** 振り返りと戦績 `M`（完了 2026-12-21）
  - 依存: UI-02, APP-03, APP-04
  - 内容: 全員の役職、日ごとの人狼度の推移（外部ライブラリを使わない軽い SVG のグラフ）、当たり・外れ、戦績（F-21）
  - 完了条件: `pnpm e2e tests/e2e/review.spec.ts` が成功する
  - 参照: 仕様 6.7・8、F-13

- [x] **UI-10** 設定 `S`（完了 2026-12-21）
  - 依存: UI-02, STO-04
  - 内容: 初心者・中級者、保存期間、データの削除、使っている版（アプリ・配信データ・witcore・モデル）、大会での注意。音声の項目は Phase 2・3 で足す
  - 完了条件: `pnpm e2e tests/e2e/settings.spec.ts` が成功する
  - 参照: 仕様 8

- [x] **UI-11** 主な流れの画面テスト `M` ★（完了 2026-12-21）
  - 依存: UI-03, UI-06, UI-07, UI-08, UI-09, UI-10
  - 内容: 固定シードと短い表示間隔で、ソロ1戦（設定 → 対戦 → 投票 → 夜 → 決着 → 振り返り）、途中で再読み込みして「続きから」、axe の違反0件を3エンジンで確かめる
  - 完了条件: `pnpm e2e tests/e2e/flows` が成功する
  - 参照: 設計 12.1（画面テスト）

#### 公開（Phase 1 は音声なしで公開する）

- [x] **REL-01** 本番のヘッダーと配信の設定 `M`（完了 2026-12-21）
  - 依存: TV-03, BASE-08
  - 内容: 配信先（DEC-04）の設定ファイル（例 `public/_headers`）に CSP・Permissions-Policy・必要なら COOP/COEP（DEC-14）。外部の解析ツールを入れていないことを CSP で保証する
  - 完了条件: 本番と同じヘッダーを付けた `vite preview` で `pnpm e2e tests/e2e/headers.spec.ts` が成功する
  - 参照: 設計 11.4、仕様 10

- [x] **REL-02** PWA の最小構成 `M`（完了 2026-12-21）
  - 依存: BASE-01, BASE-03, CNT-02
  - 内容: vite-plugin-pwa（injectManifest、`src/sw.ts`）、ロゴからアイコン（maskable を含む）、アプリ本体と配信データの事前保存（版ごとのキャッシュ）、更新は「次の起動で更新」（対局中は切り替えない）。モデルのキャッシュは UX-05 で行う
  - 完了条件: `pnpm e2e tests/e2e/pwa.spec.ts` が成功する（2回目の起動はオフラインでも表示される）
  - 参照: 設計 11.3

- [ ] **REL-03** 👤 Phase 1 で使う配信データの監修 `S`
  - 依存: CNT-04, CNT-05, CNT-07, CNT-08, CNT-09
  - 内容: CPU セリフ1,480文・性格の数値・プリセット・設定値・辞書に監修者と承認日を入れ（`content-src`）、draft を外す。アドバイス603文は GATE-2 の前に行う
  - 完了条件: `pnpm content:check --release --kinds cpu-lines,personalities,regulations,rules,dictionaries` が成功する
  - 参照: 仕様 6.5、GAP-12

- [x] **REL-04** 公開前の表示と権利表記 `S`（完了 2026-12-21）
  - 依存: UI-03, UI-10
  - 内容: 起動画面と設定の大会での注意、プライバシーの説明（端末の外に出さない）、第三者ライセンスの表記（`THIRD_PARTY_NOTICES`。モデルのライセンスは witcore から）、版の表示
  - 完了条件: `pnpm e2e tests/e2e/notices.spec.ts` が成功し、`pnpm licenses` が一覧を作る
  - 参照: 仕様 2.1・10

- [ ] **REL-05** 👤 配信先のアカウントとプレビュー配信 `S`
  - 依存: REL-01
  - 内容: 配信先（DEC-04）とドメイン（withub.jp 配下）を用意し、PR ごとのプレビュー配信と本番配信を設定する。認証情報は GitHub のシークレットに置く。既存の URL に対して画面テストを走らせる `pnpm e2e:remote` を足す
  - 完了条件: PR のプレビュー URL で `pnpm e2e:remote tests/e2e/headers.spec.ts` が成功する
  - 参照: §3.4

- [ ] **REL-06** 👤 テストプレイ `M`
  - 依存: UI-11, REL-05
  - 内容: 数名が各難易度で数戦し、「不自然な発言」「意味の分からない投票」「進行の破綻」を `docs/playtest/` に記録する。直すものは §9 にタスクとして足す
  - 完了条件: 記録があり、進行の破綻が0件
  - 参照: 仕様 11.1（CPU の自然さ）

- [ ] **GATE-1** 👤 Phase 1 ゲートと公開 `S` ★
  - 依存: GATE-0, CPU-16, UI-11, GM-04, NLU-06, REL-02, REL-03, REL-04, REL-06, OPS-02
  - 内容: 自動対戦（勝率35〜65%・破綻0件）、テストプレイで破綻なし、domain の網羅率90%以上、CPU の1ラウンド0.5秒と推理の予算、自由入力の理解率の目標を確かめ、ソロを音声なしで公開する
  - 完了条件: `docs/gates/G1.md` に合格の記録があり、本番に公開されている
  - 参照: 仕様 11

### M3 Phase 2（リアル支援）

#### アドバイス（ADV）

- [x] **ADV-01** 段階の導出 `S`（完了 2026-12-21）
  - 依存: RULE-02
  - 内容: アドバイスのフェーズ（初日・中盤・朝・最終日・決選投票前・全期間）を、段階・日・吊り数から決める
  - 完了条件: `pnpm test src/domain/advice/stage` が成功する
  - 参照: 仕様 5.6

- [x] **ADV-02** 状況判定の仕組みとタグの網羅検査（67状況）`M`（完了 2026-12-21）
  - 依存: ADV-01, CNT-03
  - 内容: 状況 ID → 判定関数の登録表。（状況×型×レベル）がちょうど1文なので、選択の中心は「どの状況を選ぶか」になる。未登録を数える（GATE-2 で0件を必須にする）
  - 完了条件: `pnpm situations:coverage --advice` が未登録数を出し、`pnpm test src/domain/advice/situations` が成功する
  - 参照: §2.2

- [x] **ADV-03** 状況判定① 共通 C01〜C31（31状況）`L`（完了 2026-12-21）
  - 依存: ADV-02, INF-08, INF-09
  - 完了条件: `pnpm situations:coverage --advice --series C` の未登録が0件で、テストが成功する
  - 参照: 付録B.1

- [x] **ADV-04** 状況判定② 村人 V01〜V06・占い師 F01〜F07・霊能者 M01〜M04・騎士 K01〜K04（21状況）`M`（完了 2026-12-21）
  - 依存: ADV-02
  - 完了条件: `pnpm situations:coverage --advice --series V,F,M,K` の未登録が0件で、テストが成功する
  - 参照: 付録B.1

- [x] **ADV-05** 状況判定③ 人狼 W01〜W10・狂人 X01〜X05（15状況）`M`（完了 2026-12-21）
  - 依存: ADV-02
  - 完了条件: `pnpm situations:coverage --advice --series W,X` の未登録が0件で、テストが成功する
  - 参照: 付録B.1

- [x] **ADV-06** 差し込みの解決と「使わない条件」`M`（完了 2026-12-21）
  - 依存: CNT-03, INF-05
  - 内容: 59種の差し込み欄を、盤面と推理から埋められるもの（{占い師A}{対抗}{白先}{黒先}{処刑者}{無口な人}{吊り数}{残り人狼数}など）と、埋められないもの（{理由}{状況要約}{要点}{結論}{本意}など。付録B.1 の初期の見込み）に分け、埋められるものの関数を作る。埋められなければ差し込みなしの文を使い、それも空（「表示しない」指定の93文）なら候補から外す。使わない条件（構造化済み）を当てる。59種すべてが分類済みであることをテストする
  - 完了条件: `pnpm test src/domain/advice/fill` が成功する
  - 参照: 設計 7.2、仕様 5.6

- [x] **ADV-07** アドバイスの選択 `M`（完了 2026-12-21）
  - 依存: ADV-03, ADV-04, ADV-05, ADV-06, TV-01
  - 内容: 絞り込み（役職・段階・レベル（GAP-16）・使わない条件）で20〜50文にし、要素（状況の一致0.4・想定場面との意味の近さ0.3・まだしていない行動0.2・矛盾との関係0.1・5分以内に出した文−0.5）を計算して rank で型ごとに1件を選ぶ。初心者は質問型を先頭にし、理由タグを付ける。GM-04 の再現性テストにアドバイスを加える
  - 完了条件: `pnpm test src/domain/advice` と `pnpm test tests/replay` が成功する
  - 参照: 設計 7.2、仕様 5.6、F-11

- [x] **ADV-08** ソロの練習モードと振り返りへの組み込み `M`（完了 2026-12-21）
  - 依存: ADV-07, UI-05, UI-09, WRK-02
  - 内容: 練習モードでアドバイス3件を下に重ねて出す。振り返りの「勝負どころ」を定型文で示す（仕様 6.7）
  - 完了条件: `pnpm e2e tests/e2e/practice-advice.spec.ts` が成功する
  - 参照: 仕様 2.2・6.7、F-11・F-13

#### リアル支援（REAL）

- [x] **REAL-01** 座席の角度の計算 `M`（完了 2026-12-21）
  - 依存: DOM-01
  - 内容: `src/domain/seating/`。円卓・長机・コの字の席の並び（自分は真下）、中央から24px以上動いたら角度が最も近い生存者の席を選ぶ、8°のヒステリシス、次の話者候補（名指しされてまだ答えていない人と、席順で次の人。最大2席）
  - 完了条件: `pnpm test src/domain/seating` が成功する
  - 参照: 設計 10.2、仕様 4.1

- [x] **REAL-02** speech Worker `M`（完了 2026-12-21）
  - 依存: WRK-01, TV-01
  - 内容: SpeechEngine のポート（TV-01）を Worker の中で使う。witcore が公開されるまでは ScriptedSpeechEngine で動かし、本物への差し替えは REAL-11 で行う。hints にプレイヤー名・読み・役職名、メモリの少ない端末は lowMemory、音声入力の画面を開いたときだけ起動して閉じたら終了、確定後に音声のバッファをゼロで埋めて捨てる。初回のモデル読み込みの案内（読み込み中も手入力で使える）
  - 完了条件: `pnpm e2e tests/e2e/speech-worker.spec.ts` が台本のエンジンで成功する
  - 参照: 設計 2.2・8・11.4、仕様 3.3・4

- [x] **REAL-03** リアルの村の設定 `M`（完了 2026-12-21）
  - 依存: UI-02, CNT-07, REAL-01, STO-03
  - 内容: プリセット・役職構成・ルール、プレイヤー名と読み、座席の登録（自分から時計回りにタップ、最大15席）、テーブルの形、利用モード（支援・記録係）、自分の役職と私的情報（F-02。ゲーム画面では★で示す）。座席が変わらなければ次のゲームに引き継ぐ
  - 完了条件: `pnpm e2e tests/e2e/real-setup.spec.ts` が成功する
  - 参照: 仕様 2.3・4.1・8、F-01・F-02・F-03

- [x] **REAL-04** 座席マップ `L`（完了 2026-12-21）
  - 依存: REAL-01, UI-01
  - 内容: SVG と Pointer Events。方向スワイプで録音、押したまま動かさなければ話者未定、録音中か直後に席をタップすると話者が決まる、席の長押しで録音、直前の発言カードをドラッグして付け替え、次の話者候補を大きく表示、死亡者は薄く表示して選べない、席ごとの振動（iPhone は表示だけ）、中央ボタン88px以上・席48px以上
  - 完了条件: `pnpm e2e tests/e2e/seatmap.spec.ts` が成功する（席が選ばれるまで0.05秒以内を測る）
  - 参照: 仕様 4.1・8.1、設計 10.2・11.1

- [x] **REAL-05** app/real: 録音から表示まで `L`（完了 2026-12-21）
  - 依存: REAL-02, WRK-02, NLU-05, STO-03
  - 内容: 設計 5.1 の1〜7（各段に計測点）。話者未定の発言は4で止める。確信度0.9以上は自動で確定して5秒の取り消しボタンを出し、それ未満は確認待ち。信頼度が低い発言は「聞き取れませんでした」と出し、続くときは手入力を案内する
  - 完了条件: `pnpm e2e tests/e2e/real-pipeline.spec.ts` が成功する（台本の音声認識で中央値0.8秒以内）
  - 参照: 設計 5.1、仕様 4・4.3・4.4

- [x] **REAL-06** リアルのプレイ画面 `L`（完了 2026-12-21）
  - 依存: REAL-04, REAL-05, ADV-07, UI-10
  - 内容: 上は日目・フェーズ・確認待ち。中は通知（矛盾はオレンジ、アドバイス3件はライトブルー、同時に最大3件）。下半分は座席マップ。最下部は音声のオン・オフ、手入力（CO・結果・投票・処刑・襲撃。F-06）、生死と日の管理（F-07）と段階を進める操作。自分の役職名は出さない（★）。音声入力中は「端末内で処理中・保存しません」と表示する。設定画面に音声の項目（音声認識の方式の自動判定の結果、音声入力のオン・オフ）を足す
  - 完了条件: `pnpm e2e tests/e2e/real-play.spec.ts` が成功する
  - 参照: 仕様 2.1・2.3・8・8.1、F-06・F-07・F-09・F-11

- [x] **REAL-07** 記録係モード `S`（完了 2026-12-21）
  - 依存: REAL-06
  - 内容: 自分の役職を入れず、役職による偏りなしで推理し、アドバイスは出さない
  - 完了条件: `pnpm e2e tests/e2e/recorder.spec.ts` が成功する
  - 参照: 仕様 2.2・2.3

- [x] **REAL-08** ログの修正と話者の付け替え `S`（完了 2026-12-21）
  - 依存: REAL-06, UI-08
  - 内容: タグの修正・削除、話者の付け替え（取り消し＋新しい話者の事実）
  - 完了条件: `pnpm e2e tests/e2e/real-log.spec.ts` が成功する
  - 参照: 仕様 4.1・4.2

- [x] **REAL-09** 書き出しと読み込み `M`（完了 2026-12-21）
  - 依存: STO-03, APP-03
  - 内容: JSON（スキーマ版つき）とテキスト。読み込みは Valibot で検証する。ソロは終了後だけ書き出せる（ネタバレ防止）。利用者が操作したときだけ行う
  - 完了条件: `pnpm test:browser src/app/review/export` が成功する
  - 参照: 仕様 10、F-14

- [x] **REAL-10** 聞き取り中の画面の点灯維持 `S`（完了 2026-12-21）
  - 依存: REAL-06
  - 内容: Screen Wake Lock を使う。画面が隠れたら外し、戻ったら取り直す
  - 完了条件: `pnpm e2e tests/e2e/wakelock.spec.ts` が成功する
  - 参照: 仕様 3.3

- [ ] **REAL-11** 本物の音声認識での確認 `M`
  - 依存: REAL-02, REAL-05, TV-05, GATE-0
  - 内容: speech Worker を witcore/speech の本物に差し替え、実機で、指を離してから表示までの時間（設計 5.1 の計測点）、端末内認識と小型 Whisper の切り替え、メモリの少ない端末の扱い、確定後にバッファが捨てられることを確かめる
  - 完了条件: `pnpm e2e:real`（本物のエンジンでの画面テスト `tests/e2e/speech.real.spec.ts`）が成功し、実機の計測結果が `docs/perf/` にある
  - 参照: 設計 5.1・8・11.4、仕様 4

- [x] **REAL-12** リアルの振り返り `M`（完了 2026-12-21）
  - 依存: REAL-06, APP-03, UI-09, ADV-07
  - 内容: ゲームの後に実際の役職を入れてから振り返りを表示する（F-13）。人狼度の当たり方（各日の人狼度の上位に実際の人狼が入ったか）を出し、アドバイスに「使った／役に立った」を付けて端末内に記録する（仕様 11.1。送信しない）
  - 完了条件: `pnpm e2e tests/e2e/real-review.spec.ts` が成功する
  - 参照: 仕様 6.7・7（F-13）・11.1

#### 評価（EVAL）

- [x] **EVAL-01** 評価セットの形式と採点 `M`（完了 2026-12-21）
  - 依存: NLU-05
  - 内容: `eval/` に発言データの形式（文字起こし・正解の分類・抽出項目）と、抽出の正解率と CER の採点を作る。音声はリポジトリに入れない（DEC-12）。見本のデータで動かす
  - 完了条件: `pnpm eval:extraction --dataset sample` が動く
  - 参照: 設計 12.1（評価セット）、仕様 11.1

- [ ] **EVAL-02** 👤 評価データを集める `M`
  - 依存: EVAL-01
  - 内容: 同意を得た練習会の録音と、人手の記録を集める。非公開の別の保管先に置く
  - 完了条件: `docs/eval/datasets.md` に件数と同意の記録がある（個人情報は書かない）
  - 参照: 仕様 11.1、DEC-12

- [ ] **EVAL-03** 評価と調整（抽出の正解率85%以上）`L`
  - 依存: EVAL-02, REAL-11
  - 内容: 辞書・正規表現・分類層を調整する
  - 完了条件: `pnpm eval:extraction --dataset private --assert 0.85` が成功する
  - 参照: 仕様 11.1

- [ ] **GATE-2** 👤 Phase 2 ゲート `S`
  - 依存: EVAL-03, REAL-06, REAL-07, REAL-08, REAL-09, REAL-10, REAL-11, REAL-12, ADV-08
  - 内容: 練習会で抽出85%以上、応答の中央値0.8秒、アドバイス603文の監修（`pnpm content:check --release`）、状況判定の未登録0件を確かめる
  - 完了条件: `docs/gates/G2.md` に合格の記録がある
  - 参照: 仕様 11

### M4 Phase 3（UX）

- [x] **UX-01** 読み上げ `M`（完了 2026-12-21）
  - 依存: APP-02, REAL-06, CNT-05, UI-10
  - 内容: speechSynthesis を使う。リアル支援は矛盾とアドバイスの先頭1件（同じ内容は1日1回）、ソロは CPU のセリフ（性格の声の高さと速さの目安）。日本語の声を選ぶ。設定画面とソロの設定に読み上げの項目（種類と声）を足す
  - 完了条件: `pnpm e2e tests/e2e/tts.spec.ts` が成功する
  - 参照: 仕様 3.2・8.1、F-12

- [x] **UX-02** 声でのソロの対話 `M`（完了 2026-12-21）
  - 依存: REAL-02, REAL-04, APP-02
  - 内容: ソロで押して話す。スワイプした席の CPU が質問の相手、スワイプしなければ全員への質問
  - 完了条件: `pnpm e2e tests/e2e/solo-voice.spec.ts` が成功する（台本のエンジン）
  - 参照: 仕様 6.3、F-22

- [x] **UX-03** 方位での座席マップの回転 `M`（完了 2026-12-21）
  - 依存: REAL-04
  - 内容: 端末が水平（傾き15°以内）のときだけ DeviceOrientation の方位で回す。指で操作している間は止める。iPhone は初回に許可を求め、許可がなければ回転しない
  - 完了条件: `pnpm e2e tests/e2e/orientation.spec.ts` が成功する（センサーの値を擬似的に入れる）
  - 参照: 設計 10.2、仕様 4.1

- [x] **UX-04** 最低輝度モード `S`（完了 2026-12-21）
  - 依存: REAL-06
  - 内容: プレイ画面の通知以外を更に暗くする
  - 完了条件: `pnpm e2e tests/e2e/dim-mode.spec.ts` が成功する
  - 参照: 仕様 8.1

- [ ] **UX-05** PWA の仕上げ（完全なオフライン）`M`
  - 依存: REL-02, TV-05
  - 内容: モデルを版ごとのキャッシュに入れ、全機能をオフラインで動かす。更新の切り替え、ホーム画面への追加の案内（特に iPhone。保存期間の面でも勧める）
  - 完了条件: `pnpm e2e tests/e2e/offline.spec.ts` が成功する（初回の後は通信なしで全機能が動く）
  - 参照: 設計 11.3、F-23

- [x] **UX-06** 電池の軽量モード `S`（完了 2026-12-21）
  - 依存: REAL-06
  - 内容: 手入力だけのモードを設定に置き、電池が少ないと分かる端末では勧める
  - 完了条件: `pnpm e2e tests/e2e/light-mode.spec.ts` が成功する
  - 参照: 仕様 10

- [ ] **UX-07** 👤 実機テスト `M`
  - 依存: UX-01, UX-02, UX-03, UX-04, UX-05, UX-06, REAL-11
  - 内容: iPhone・Android・iPad で各1機種以上、設計 11.1 の予算と主な流れを確かめる
  - 完了条件: `docs/perf/devices-final.json` と `docs/playtest/device-test.md` に結果がある
  - 参照: 設計 12.1（実機テスト）

- [x] **UX-08** ソロの会話の流れ `M`（完了 2026-12-21）
  - 依存: UI-05, APP-02, CPU-13
  - 内容: 利用者の要望（ひとりゲームの流れが分かりづらい）への対応。始めに役職の人数を見せる、ニックネーム、質問の相手に「みんな」、相手を選んだあとに質問の内容を書ける、訂正ボタン、質問すると相手がすぐ答えてほかの CPU が反応する、キャラクター名チカをサヤに改める（ADR 0014・GAP-33）
  - 完了条件: `pnpm e2e tests/e2e/solo-flow.spec.ts` が成功する
  - 参照: 仕様 6.3・6.5

- [x] **UX-09** 人狼の雰囲気の見た目とロゴのヘッダー `M`（完了 2026-12-21）
  - 依存: UI-02, UX-08
  - 内容: 利用者の要望への対応。全体を月夜の村の見た目にする（紺がかった黒の地・月の金の差し色・明朝の見出し）。どの画面にもロゴを置いた高さ 56px のヘッダーを出し、ロゴでホームへ、下へ読み進めると隠れて上へ戻すと現れる。ソロの議論を発言ごとの吹き出しにし、あなたは右・ほかの人は左にずらして、新しい発言に合わせて下へ送る（ADR 0017）
  - 完了条件: `pnpm e2e tests/e2e/header.spec.ts tests/e2e/solo-flow.spec.ts tests/e2e/components.spec.ts` が成功する
  - 参照: 仕様 8・8.1

- [x] **UX-10** ソロの発言欄とボタンの並び `M`（完了 2026-12-22）
  - 依存: UX-09
  - 内容: 利用者の要望への対応。あなたの番は議論の枠を、使っている入力（手入力の欄か声の座席マップ）のすぐ上に浮かせて出し、枠の下にも日目・ラウンドとあなたの役職を書く。「投票へ」を左、「次へ」を右に広く並べる。プレイ画面・盤面・ログの切り替えをボタンにし、ログからもプレイ画面へ戻れる（右へスワイプも）。ソロの対戦の間はページの跳ね返りを止める（ADR 0019）
  - 完了条件: `pnpm e2e tests/e2e/solo-composer.spec.ts tests/e2e/solo-flow.spec.ts tests/e2e/board.spec.ts` が成功する
  - 参照: 仕様 6.3・8

- [x] **UX-11** プレイ・ホーム・設定の画面の作り直し `L`（完了 2026-12-22）
  - 依存: UX-10
  - 内容: 利用者の要望への対応。ソロの議論を1画面に収め、顔ぶれ・名乗りのまとめを上に、操作を下に置く。投票と夜は顔で選んでから決める。朝の知らせを出す。ホームに夜の村の絵と「続きから」と下のメニューを置く。ソロの設定は横に並べた選択と「くわしい設定」にまとめ、リアルの設定の誤りは始めようとしてから出す。リアルのプレイ画面は切り替えを設定のシートへ移し、手で記録と進めるボタンを下に置く（ADR 0020・GAP-37）
  - 完了条件: `pnpm test src/app/solo/summary.test.ts` と `pnpm e2e --project chromium` が成功する
  - 参照: 仕様 6・8・8.1

- [x] **UX-12** ソロの投票から議論へ戻る・振り返りから次のゲーム `S`（完了 2026-12-22）
  - 依存: UX-11
  - 内容: 利用者の要望への対応。ソロの投票の画面に「← プレイ画面へ」を置き、まだ誰も投票していなければ議論の画面に戻れる（決選と夜は戻れない）。振り返りの画面の下に「もう一度遊ぶ」を置き、ソロの設定へ進む（ADR 0021・GAP-38）
  - 完了条件: `pnpm test src/domain/gm/engine.test.ts src/domain/rules/progress.test.ts` と `pnpm e2e tests/e2e/solo-vote-night.spec.ts tests/e2e/review.spec.ts tests/e2e/real-review.spec.ts` が成功する
  - 参照: 仕様 6.3・6.7、設計 4.2

- [x] **UX-13** プレイ画面の下端を落ち着かせ、音声入力のボタンに文字を付ける `S`（完了 2026-12-22）
  - 依存: UX-12
  - 内容: 利用者の要望への対応。iPhone の Safari の下のバーが出入りしても、プレイ画面（ソロの対戦・リアルの村）のページの下端がずれないようにし、跳ね返りをリアルの村でも止める。話すたびにページが上へ送られるのを止め、録音中の文で行が増え減りしないようにする。音声入力のボタンはマイクの絵と「音声入力」の文字で示す（ADR 0022）
  - 完了条件: `pnpm e2e tests/e2e/solo-composer.spec.ts tests/e2e/solo-voice.spec.ts tests/e2e/real-play.spec.ts` が成功する
  - 参照: 仕様 4.1・8

- [x] **UX-14** ソロの盤面に全部の投票の結果を出す `S`（完了 2026-12-22）
  - 依存: UX-13
  - 内容: 利用者の要望への対応。ソロの盤面に「投票の結果」を置き、全部の日の投票と決選投票を、入れられた人ごとに票数・入れた人・処刑の印で並べる。対戦モードの進行中にも出す。リアルの村の盤面は変えない（ADR 0023・GAP-39）
  - 完了条件: `pnpm test src/app/board/board.test.ts` と `pnpm e2e tests/e2e/board.spec.ts tests/e2e/solo-vote-night.spec.ts` が成功する
  - 参照: 仕様 5.1・8

- [x] **UX-15** 噛み合う CPU の会話と、自動で進む議論 `L`（完了 2026-12-22）
  - 依存: UX-14
  - 内容: 利用者の要望への対応。発言を1つずつ進め、1つ出るたびに CPU が聞いてから、いちばん話したい人が話す。向けられたことへの返事・直前の発言への反応・自分から出す話題を分け、返していないことを覚える。ソロの議論は自動で進み、あなたはいつでも割り込める。書いている間などは待ち、「話を止める」で止められる。話しかけた相手を吹き出しに出す（ADR 0025・GAP-41）
  - 完了条件: `pnpm test src/domain/cpu/talk.test.ts`・`pnpm selfplay --games 1000 --preset 9,12 --difficulty all --assert`・`pnpm e2e --project chromium` が成功する
  - 参照: 仕様 6.3・6.5、設計 5.2

- [x] **UX-16** リアルの村の座席・アドバイス・投票を使いやすくする `M`（完了 2026-12-23）
  - 依存: UX-15
  - 内容: 利用者の要望への対応。座席の名前を任意にし（書かない席は番号）、席をドラッグして動かすと選んだ形の並びに収まるようにする。プレイ画面の上の通知を、アドバイスが3つとも見える高さにする。投票の記録は投票先を上、投票した人を下にし、投票した人をまとめて選べて、閉じずに続けて入れられるようにする（ADR 0027・GAP-42）
  - 完了条件: `pnpm test src/app/real/setup.test.ts src/domain/utterance` と `pnpm test:browser src/app/real/session.browser.test.ts`、`pnpm e2e tests/e2e/real-setup.spec.ts tests/e2e/real-play.spec.ts tests/e2e/real-review.spec.ts` が成功する
  - 参照: 仕様 4.1・5.6・8、F-01・F-06・F-11

- [x] **UX-17** リアルの村の名前の全クリアと、円の上での投票 `S`（完了 2026-12-23）
  - 依存: UX-16
  - 内容: 利用者の要望への対応。設定の座席に「名前を全部消す」を置き、引き継いだ名前と読みを一度に消せるようにする（書き始めるまでは元に戻せる）。プレイ画面の投票の段階では、話すときの円の名前を押すだけで、投票先と投票した人を選んで記録できるようにする（ADR 0028・GAP-43）
  - 完了条件: `pnpm test src/app/real/setup.test.ts` と `pnpm e2e tests/e2e/real-setup.spec.ts tests/e2e/real-play.spec.ts` が成功する
  - 参照: 仕様 4.1・8、F-01・F-06

- [x] **UX-18** ソロの議論を止めた状態で開き、CPU の話す間を長くする `S`（完了 2026-12-23）
  - 依存: UX-17
  - 内容: 利用者の要望への対応。対戦の画面を開いたとき、CPU の会話は止めておき、「みんなの話を聞く」で始める。始め方をボタンの上に出す。発言の間の基準を 1.5 秒から 2.1 秒にする。話す内容と戦い方は変えない（ADR 0029・GAP-44）
  - 完了条件: `pnpm e2e tests/e2e/solo-play.spec.ts tests/e2e/solo-composer.spec.ts` が成功する
  - 参照: 仕様 6.3・8

- [x] **UX-19** 円での投票の訂正 `S`（完了 2026-12-23）
  - 依存: UX-17
  - 内容: 利用者の要望への対応。リアルの村の投票の円の下に「訂正」を置く。選んでいる途中は最後に選んだ名前から1つずつ戻し、記録した後は、直す人と正しい投票先を選んで直すか、票を消せるようにする。直した票はログの行にも合わせる（ADR 0030・GAP-45）
  - 完了条件: `pnpm test src/app/real/votecircle.test.ts` と `pnpm test:browser src/app/real/session.browser.test.ts`、`pnpm e2e tests/e2e/real-play.spec.ts` が成功する
  - 参照: 仕様 4.1・8、F-06

- [ ] **GATE-3** 👤 Phase 3 ゲート `S`
  - 依存: UX-07
  - 内容: 実機テストの合格を確かめ、Phase 3 を公開する
  - 完了条件: `docs/gates/G3.md` に合格の記録がある
  - 参照: 仕様 11

### 継続運用（OPS）

- [ ] **OPS-01** 依存の更新（Dependabot）`S`
  - 依存: BASE-08
  - 内容: witcore は新版ごとに PR を作る（GitHub Packages の認証つき。👤 シークレットの登録）。ほかはセキュリティ更新と月1回のまとめ。TypeScript 7 と typescript-eslint の対応状況もここで追う
  - 完了条件: `.github/dependabot.yml` があり、試しの PR が作られる
  - 参照: 仕様 3.4

- [x] **OPS-02** 毎夜の自動対戦 `S`（完了 2026-12-21）
  - 依存: CPU-15, BASE-08
  - 内容: GitHub Actions の定期実行。行列で分けて走らせ、結果を成果物に残し、前回との差を出す
  - 完了条件: 手動起動（workflow_dispatch）で完走し、結果が保存される
  - 参照: 設計 12.1（毎夜）

- [ ] **OPS-03** witcore の版を上げるときの確認 `S`
  - 依存: OPS-01, OPS-02, EVAL-01
  - 内容: 更新の PR で自動対戦と評価セットを回し、結果を PR に残す。人狼での先行利用（目安2週間）の記録を `docs/witcore-adoption.md` に残す（仕様 3.4 の流れの2）
  - 完了条件: 手順書があり、試しの更新 PR で検査が回る
  - 参照: 仕様 3.4

- [x] **OPS-04** リリースの手順 `S`（完了 2026-12-21）
  - 依存: REL-01
  - 内容: 版番号（アプリは semver、配信データは別の版）、変更履歴、戻し方（witcore の版を前に戻す、配信データの版を戻す）
  - 完了条件: `docs/release.md` がある
  - 参照: 仕様 3.4

- [x] **OPS-05** CI の時間を減らす `S`（完了 2026-12-23）
  - 依存: BASE-08
  - 内容: 利用者の要望への対応。ブラウザの準備が詰まったら打ち切って配信元を変えてやり直す。main に入ったコミットが、入れる前の手動起動で全部のテストに通っていれば、同じテストをくり返さない（ADR-0026）
  - 完了条件: 省く場合・省かない場合・打ち切る場合を、GitHub Actions の実行で確かめる
  - 参照: 設計 11.1

---

## 9. 判断待ち・作業記録

エージェントは、進めないタスクや決めたことをここに1行ずつ追記する。

| 日付 | タスク | 記録（待っているもの・決めたこと） | 次の行動 |
|---|---|---|---|
| 2026-12-20 | — | 計画の初版を作成（入力資料の分析結果は付録B） | BASE-01 から着手 |
| 2026-12-20 | BASE-01 | 6資料を取り込んだ。仕様書は読み直しても rev 238 のままで、XML も前回と同一。ロゴは画素を調べると元の名前と色が逆だったため、絵柄の色で名付け（`logo-inverted.png`→`logo-black.png`、`logo-optimized.png`→`logo-white.png`）、§1 を訂正した。SHA-256 は元の6点だけを載せた（Markdown は `core.autocrlf` で値が変わるため）。`pnpm verify` は BASE-08 で作るので未実施 | BASE-02 |
| 2026-12-21 | EXT-01 | 🔗 witcore のリポジトリと担当が未定。witcore を使うタスク（EXT-02〜06・NLU-06 の埋め込み分類・REAL-02 の文字起こし）は、それまで規則の分類と仮の実装で進める | 人が決めたら EXT-02 から |
| 2026-12-21 | REL-03 | 👤 配信データ（advices・cpu-lines・personalities・regulations・rules・dictionaries・characters）はすべて draft・未監修。監修者と承認日を xlsx に入れてもらう | 監修後に `pnpm content:build` |
| 2026-12-21 | OPS-01 | `.github/dependabot.yml` を置いた。👤 GitHub Packages を読むシークレット `GH_PACKAGES_TOKEN`（Dependabot 用）の登録と、リポジトリ設定で Dependabot security updates を有効にすることが必要。試しの PR は Dependabot の初回の実行で作られる | 人がシークレットを登録 |
| 2026-12-21 | CPU-16 | 12人村の初級（36.9%）と上級（62.8%）は目標の端に近い。CPU の振る舞いを変えたら `pnpm selfplay --games 1000 --preset 9,12 --difficulty all --assert` を回す（毎夜の自動対戦 OPS-02 でも見る） | — |
| 2026-12-21 | ADV-06 | 差し込みなしの文に、元の資料の置き換えで語が重なったものがある（A-0558「投票を集めた投票を集めた人」、A-0602「発言の少ない発言の少ない人」）。content/*.json は手で直さないので、👤 監修（REL-03）で advices.xlsx の「差し込みなしの文」を直してもらう | 監修のときに直す |
| 2026-12-21 | EVAL-02 | 👤 練習会で評価データを集める（音声はリポジトリに入れない。DEC-12）。形式と採点は EVAL-01 の `eval/datasets/<名前>.extraction.jsonl` と `pnpm eval:extraction` | 人がデータを集める |
| 2026-12-21 | OPS-01 | Dependabot の PR はまだない（`gh pr list --author app/dependabot` が0件）。シークレットの登録と、Dependabot の初回の実行を待つ | PR ができたら完了にする |
| 2026-12-21 | TV-04 | 👤 実機（iPhone・Android 4GB 級・iPad）で `pnpm dev:https` の `/bench.html` を開いて計測し、書き出した JSON を `docs/perf/devices-YYYYMMDD.json` に置く（手順は docs/dev/device-testing.md） | 人が実機で測る |
| 2026-12-21 | REL-01 | COOP/COEP（DEC-14）は TV-06 の結果が出るまで付けたままにする（docs/hosting.md）。シングルスレッドで予算内なら外すか決める | TV-06 の後に見直す |
| 2026-12-21 | UI-05 | CPU のセリフの差し込みで、あなたの名前が「あなた」なので「あなたさん」になる。設定で呼び名を決められるようにするか、セリフの側で二人称にするかを決める（配信データの監修 REL-03 と一緒に） | 人が決める |
| 2026-12-21 | REL-05 | 👤 main の配信は `wrangler.jsonc`（Cloudflare Workers の Static Assets、village-log.withub.jp、Workers Builds）で用意済み。残りは PR ごとのプレビュー配信（いまは preview_urls: false）とその URL、`pnpm e2e:remote` で確かめる先の決定 | 人がプレビューの方式を決める |
| 2026-12-21 | REL-05 | 👤 本番（village-log.withub.jp）のページに Cloudflare が Web Analytics のビーコン（static.cloudflareinsights.com/beacon.min.js）を差し込んでいる。CSP で止まるので外へは送られないが、外部の解析ツールは入れない約束なので、Cloudflare の管理画面で Web Analytics（RUM）の自動設定をこのサイトで切る。切るまで `pnpm e2e:remote tests/e2e/headers.spec.ts` は CSP 違反で落ちる（それが正しい） | 人が Cloudflare の設定を変える |
| 2026-12-21 | REL-05 | 解析のビーコンの件は解決。Web Analytics のホスト名ごとの除外は Pro 以上でしか使えず、ゾーンで切るとほかのサイトも止まるため、ゾーンの設定は変えずにページへ `Cache-Control: no-transform` を付けた（GAP-31）。本番で差し込みが消え、`pnpm e2e:remote tests/e2e/headers.spec.ts` が通る | — |
| 2026-12-21 | — | エージェントが進められるタスクはすべて完了（116/140）。残りの24件は人・外部の作業待ち: 👤 TV-04・TV-06・GATE-0・REL-03・REL-05・REL-06・GATE-1・EVAL-02・GATE-2・UX-07・GATE-3、🔗 EXT-01〜06・TV-05。それらを待つもの: NLU-06・UX-05（TV-05 の witcore の初版）、REAL-11（TV-05・GATE-0）、EVAL-03（EVAL-02 の評価データ）、OPS-01（Dependabot の初回の PR とシークレット）、OPS-03（OPS-01） | 人・外部の作業が済んだら `pnpm plan:next` から |
| 2026-12-21 | UX-08 | 利用者の要望で、ソロの会話の流れを直した（ADR 0014）。UI-05 の「あなたさん」の件は、ソロの設定のニックネームで解いた（空なら今までどおり「あなた」） | — |
| 2026-12-21 | TV-05 | 🔗 利用者の依頼で、witcore 0.2.0 の型と採点を先に取り込んだ（ADR 0016・GAP-35）。リポジトリは `WitHub-Project/Wit-Core`。残りは 1.0.0 の公開（EXT-06）と、契約テストを埋め込み・音声認識の本物にもかけること（モデルの配信元 DEC-03 の後）なので、TV-05 は未完了のまま | DEC-03 は決定（REAL-11 の行） |
| 2026-12-21 | UX-09 | 利用者の要望で、見た目を人狼の雰囲気にし、ロゴのヘッダーとソロの吹き出しを入れた（ADR 0017）。明朝体は端末の書体で、ない端末では serif になる。実機（UX-07）でヘッダーの出し入れと吹き出しの送り方を確かめる | 実機で確かめる |
| 2026-12-21 | REAL-11 | DEC-03 を寄り添いノートと同じ方法に決めた（ADR 0018。先に R2 に決めたが、何も作らずに変えた）。speech Worker に本物をつなぎ、マイクの取り込み・モデルの取得と保存・準備の画面・モデルを分けて配る Worker を作った。`pnpm e2e:real`（開発機の Chromium・本番と同じ Worker・合成音声「私は占い師です」）は成功。完了条件のうち実機の計測と GATE-0 が残るので未完了のまま | main に出す前か後に、実機（iPhone・Android）で確かめ、TV-06 で測る |
| 2026-12-22 | UX-10 | 利用者の要望で、ソロの議論の枠を入力のすぐ上に出し、「次へ」を広くし、画面の切り替えをボタンにした（ADR 0019）。iPhone の Safari の下のバーは、下端の跳ね返りを止めるところまでしかページからは触れない。実機（UX-07）で、下端でバーが縮んだままか、キーボードを出したときに枠と入力欄が一緒に見えるかを確かめる | 実機で確かめる |
| 2026-12-22 | UX-11 | 利用者の要望で、プレイ・ホーム・設定の画面を作り直した（ADR 0020）。Safari の下のバーとキーボードを出したときの見え方は、画面テストでは確かめられない | 実機（UX-07）で確かめる |
| 2026-12-22 | UX-12 | 利用者の要望で、ソロの投票の画面から議論へ戻れるようにし（誰もまだ投票していないときだけ）、振り返りの画面に「もう一度遊ぶ」を置いた（ADR 0021・GAP-38） | — |
| 2026-12-22 | UX-13 | 利用者の要望で、プレイ画面の下端が iPhone の Safari の下のバーの出入りでずれないようにし、音声入力のボタンに文字を付けた（ADR 0022）。バーそのものの動きは画面テストでは確かめられない | 実機（UX-07）で確かめる |
| 2026-12-22 | UX-14 | 利用者の要望で、ソロの盤面に全部の投票の結果を出した（ADR 0023・GAP-39） | — |
| 2026-12-22 | CPU-17 | 利用者の要望で、毎晩の自動対戦を全部の構成×難易度に広げ、会話と戦い方を測って1回目の改善をした（ADR 0024・`docs/tuning-log.md`）。毎晩の手順は `docs/dev/nightly-selfplay.md`。同じシードの24,000戦で、会話の不自然さの指標はすべて下がり、破綻は0件。中級と上級の強さの差と、最終盤の人狼陣営の票が次の候補 | 毎晩、手順書に沿って続ける。main に入れるのは利用者の了承の後 |
| 2026-12-22 | UX-15 | 利用者の要望で、ソロの議論を発言ごとに進め、自動で流れるようにした（ADR 0025）。同じ日に入った CPU-17（ADR 0024）の決めごとは、発言を1つずつ進める形の上に移した。間の長さの感じ方と、読み上げの終わりを待つ動きは、実機で確かめていない | 実機（UX-07）で確かめる |
| 2026-12-23 | OPS-05 | 利用者の了承で、CI のブラウザの準備の詰まりを打ち切り、通ったコミットのテストを main でくり返さないようにした（ADR 0026） | — |
| 2026-12-23 | UX-16 | 利用者の要望で、リアルの村の座席の名前を任意にして席をドラッグで動かせるようにし、アドバイスを3つとも見える高さにし、投票の記録を投票先からまとめて続けて入れられるようにした（ADR 0027・GAP-42）。背の低い端末（iPhone SE など）では「話す」のボタンを優先し、アドバイスの枠の中を送る。指でのドラッグは実機で確かめていない | 実機（UX-07）で確かめる |
| 2026-12-23 | CPU-17 | 毎晩の自動対戦の2回目の改善。CPU が、偽物と見た占い師の結果を信じたように話すのをやめた（`docs/tuning-log.md`）。同じシードの24,000戦で、その割合は中級 16.6% → 2.9%、上級 16.4% → 3.7%。勝率と戦い方の指標は変わったとは言えず、破綻は0件 | main に入れるのは利用者の了承の後。次は、言葉と投票の食い違い |
| 2026-12-23 | UX-17 | 利用者の要望で、リアルの村の設定に「名前を全部消す」を置き、投票の段階では円の名前を押すだけで票を記録できるようにした（ADR 0028・GAP-43）。指での押しやすさは実機で確かめていない | 実機（UX-07）で確かめる |
| 2026-12-23 | UX-18 | 利用者の要望で、ソロの議論を止めた状態で開くようにし、CPU の発言の間を 1.4 倍にした（ADR 0029・GAP-44）。間の長さの感じ方は人によるので、遊んでもらって確かめる | 利用者に確かめる |
| 2026-12-23 | UX-19 | 利用者の要望で、リアルの村の投票の円に「訂正」を置き、押し間違いを1つ戻すことと、記録した票を直す・消すことをできるようにした（ADR 0030・GAP-45）。指での押しやすさは実機で確かめていない | 実機（UX-07）で確かめる |

---

## 10. 追跡表

### 10.1 機能（仕様 7）→ タスク

| ID | 機能 | 段階 | タスク |
|---|---|---|---|
| F-01 | 村の作成 | 1 | CNT-07, RULE-01, UI-04, REAL-03 |
| F-02 | 自分の役職の入力 | 2 | REAL-03 |
| F-03 | 利用モードの選択 | 1 | UI-03, UI-04, REAL-03 |
| F-04 | 押して話す文字起こし | 2 | REAL-02, REAL-04, REAL-05, REAL-11 |
| F-05 | 項目の自動抽出 | 1 | NLU-01, NLU-02, NLU-05 |
| F-06 | 手入力 | 2 | REAL-06 |
| F-07 | 生死・日の管理 | 2 | RULE-02, REAL-06 |
| F-08 | CO 状況マトリクス | 1 | DOM-03, UI-07 |
| F-09 | 矛盾検知 | 1 | INF-08, UI-07, REAL-06 |
| F-10 | 人狼度の計算と表示 | 1 | INF-05, INF-06, INF-09, UI-07 |
| F-11 | 発言アドバイス | 2 | ADV-01〜ADV-08, REAL-06 |
| F-12 | 音声の読み上げ | 3 | UX-01 |
| F-13 | 振り返り | 1 | APP-03, UI-09, ADV-08, REAL-12 |
| F-14 | 書き出し・読み込み | 2 | REAL-09 |
| F-15 | ソロのゲーム作成 | 1 | UI-04, APP-02 |
| F-16 | GM 進行 | 1 | RULE-02, GM-02, GM-03 |
| F-17 | CPU の思考 | 1 | CPU-01, CPU-02, CPU-03, CPU-14 |
| F-18 | CPU の発言 | 1 | CPU-04〜CPU-13 |
| F-19 | あなたの発言 | 1 | NLU-05, APP-02, UI-05 |
| F-20 | 投票と夜の行動 | 1 | GM-03, UI-06 |
| F-21 | 戦績 | 1 | APP-04, UI-09 |
| F-22 | 音声での発言（ソロ） | 3 | UX-02 |
| F-23 | オフライン動作 | 3 | REL-02, UX-05 |

### 10.2 予算（設計 11.1・仕様 10）→ タスク

| 項目 | 予算 | 確かめるタスク |
|---|---|---|
| リアル支援の応答 | 指を離してから表示まで中央値0.8秒 | REAL-05, REAL-11, EVAL-03, GATE-2 |
| スワイプで席が選ばれるまで | 0.05秒 | REAL-04 |
| 手入力から推理の更新 | 0.3秒 | WRK-02 |
| ソロの CPU の1ラウンド | 0.5秒（9人村） | CPU-13, WRK-03, GATE-1 |
| 夜の行動の決定 | 1秒 | WRK-03 |
| 推理（内訳の列挙） | 15人村で300ms | INF-04, INF-06, TV-04 |
| 画面の読み込み | 初回以外で3秒以内 | REL-02, UX-07 |
| 画面の JS | 圧縮後150KB以下 | BASE-08 |
| モデル | 合計400MB以下。テキストのソロは150MB以下 | TV-06, UX-05 |
| 電池 | 1時間の対局で15%以下 | TV-06, UX-07 |

### 10.3 テストの種類（設計 12.1）→ タスク

| 種類 | タスク |
|---|---|
| 単体テスト（domain、網羅率90%以上） | BASE-06 と domain の各タスク |
| 推理の正解テスト | INF-01, INF-03, INF-05 |
| 再現性テスト | GM-04, ADV-07 |
| CPU 自動対戦 | CPU-15, CPU-16, CPU-17, OPS-02 |
| 評価セット | EVAL-01, EVAL-02, EVAL-03, OPS-03 |
| 画面テスト | UI-11, REAL-04, REAL-06 |
| 実機テスト | TV-04, TV-06, REAL-11, UX-07 |

### 10.4 モジュール（設計 3）→ タスク

| モジュール | タスク |
|---|---|
| domain/board | DOM-02, DOM-03 |
| domain/rules | RULE-01, RULE-02 |
| domain/inference | INF-01〜INF-09 |
| domain/utterance | NLU-01〜NLU-05 |
| domain/advice | ADV-01〜ADV-07 |
| domain/gm | GM-01〜GM-03 |
| domain/cpu | CPU-01〜CPU-14 |
| domain/ports・seating・content（§4 の補足） | TV-01, REAL-01, CNT-01 |
| app/solo | APP-02 |
| app/real | REAL-05 |
| app/review | APP-03, REAL-09, REAL-12 |
| app/content | APP-01 |
| workers（speech・brain・cpu） | WRK-01, REAL-02, REAL-11, WRK-02, WRK-03 |
| 共通ライブラリ witcore（別リポジトリ） | EXT-01〜EXT-06, TV-01, TV-05 |
| storage | STO-01〜STO-06 |
| ui/screens | UI-02〜UI-10, REAL-03, REAL-06 |
| ui/seatmap | REAL-04 |
| ui/components | UI-01 |
| sw.ts | REL-02, UX-05 |
| content/ | CNT-02〜CNT-10 |
| eval/ | CPU-15, EVAL-01, EVAL-03 |
| tests/ | BASE-06, BASE-07, TV-01, GM-04 |

---

## 11. リスクと対策

| リスク | 影響 | 対策 | 関係するタスク |
|---|---|---|---|
| witcore の初版が遅れる（別リポジトリ・寄り添いノートとの共同作業） | GATE-0 と GATE-1 は witcore を前提にしている（TV-06・NLU-06 を通じて）ので、公開が遅れる。Phase 2 の音声の本番確認（REAL-11）も止まる | 開発はポートとフェイクで止めずに進める（規則ベースの分類、埋め込みを使わない CPU のセリフ、台本の音声エンジン）。witcore が間に合わないときに規則ベースの分類のまま Phase 1 を公開するかは、👤 が GATE-1 で判断し、G1.md に記録する（GATE-0 の該当項目と NLU-06 を免除する） | DEC-15, EXT-01〜EXT-06, TV-01, NLU-04, CPU-12, REAL-02 |
| 性能の低い端末で推理が遅い | 応答の予算を超える | 早い段階のベンチと実機計測、型付き配列、増分更新、CPU 間での列挙の共有 | INF-04, INF-06, TV-04, CPU-01 |
| CPU の発言が不自然（300セットの状況判定の質） | ソロの面白さと公開の判断 | カテゴリごとに分けて作る、網羅検査、自動対戦とテストプレイ | CPU-04〜CPU-11, CPU-16, REL-06 |
| 配信データが未監修のまま | 公開できない | draft の印と `--release` の検査を公開のゲートにする | CNT-02, REL-03, GATE-2 |
| iPhone の制約（振動しない、方位センサーに許可が要る、ホーム画面に追加しないと保存が7日で消える場合がある） | 操作感と記録の消失 | 表示で代わりに知らせる、許可の案内、ホーム画面への追加と書き出しを勧める | REAL-04, UX-03, STO-04, UX-05 |
| マルチスレッドの WASM にヘッダーが要る | 音声認識が遅い、配信先の作り直し | 早めにヘッダーを試し、計測で要否を決める | TV-03, TV-06, GATE-0 |
| モデル配信の通信費 | 運用の費用 | Workers の静的アセットから配る（転送料がかからない）。Worker は `/models/*` だけで動く | DEC-03 |
| 版の更新で再現性が崩れる | 振り返りと不具合調査ができない | ゲームごとに版を記録、ゴールデン値テスト、乱数ライブラリの完全な固定 | GM-01, GM-04, STO-03 |
| TypeScript 7 に移れない | 型検査の速さの恩恵を受けられない | 6.0.3 に固定し、typescript-eslint の対応を追う | OPS-01 |
| Comlink の更新が止まっている | 将来の不具合 | 薄い包みに閉じ込め、自前の実装に置き換えられるようにする | WRK-01 |
| 練習会の音声（個人情報）の扱い | 信頼と法令 | リポジトリ外の非公開の保管、同意の記録、評価後の削除の方針 | DEC-12, EVAL-02 |
| Preact 11 と周辺ライブラリの互換性 | 雛形の作り直し | BASE-03 で確かめ、問題があれば 10 系の最終版に戻す | BASE-03 |

---

## 付録A コード上の名前

| 区分 | 日本語 | コード |
|---|---|---|
| 役職 | 村人・占い師・霊能者・騎士・人狼・狂人 | villager・seer・medium・knight・werewolf・madman |
| 陣営 | 村人陣営・人狼陣営（人狼＋狂人） | village・wolf |
| 性格 | 穏やか・強気・慎重・おしゃべり | calm・bold・careful・chatty |
| 性別（セリフ） | 男性・女性・兼用 | male・female・any |
| アドバイスの型 | 整理・質問・主張 | organize・ask・assert |
| 対象レベル | 初心者・共通・中級者 | beginner・common・intermediate |
| アドバイスのフェーズ | 初日・中盤・朝・最終日・決選投票前・全期間 | firstDay・midgame・morning・finalDay・beforeRunoff・any |
| 難易度 | 初級・中級・上級 | easy・normal・hard |
| 利用モード | 対戦・練習・支援・記録係・振り返り | battle・practice・assist・recorder・review |
| テーブルの形 | 円卓・長机・コの字 | round・long・ushape |
| 矛盾の種別 | 確定・注意 | definite・caution |
| 事実の状態 | 確認待ち・確定 | pending・confirmed |
| 段階（設計 4.1） | — | setup・night0・morning・day・vote・runoff・execution・night・ended |

---

## 付録B 配信データの分析結果（2026-12-20）

### B.1 発言アドバイス定型文ライブラリ v1

- 603文（シートは空行を含めて999行）。版はすべて v1。監修者・承認日はすべて空
- 対象役職: 全役職279・人狼90・占い師63・村人54・狂人45・霊能者36・騎士36
- 型: 整理・質問・主張が各201。対象レベル: 初心者・共通・中級者が各201
- フェーズ: 中盤189・全期間180・初日108・朝81・最終日36・決選投票前9
- 状況 ID（67、各9文、状況タグと1対1）: C01〜C31（共通）、V01〜V06（村人）、F01〜F07（占い師）、M01〜M04（霊能者）、K01〜K04（騎士）、W01〜W10（人狼）、X01〜X05（狂人）
- 想定場面は状況ごとに共通（「／」で区切ると140文）

**使わない条件（15種）の構造化**

| 元の文 | 件数 | 構造化 |
|---|---|---|
| （空） | 265 | なし |
| 自分が人狼でないときは使わない | 76 | requireSelfRole: werewolf |
| 自分が占い師でないときは使わない | 53 | requireSelfRole: seer |
| 差し込み欄が埋まらないときは表示しない | 50 | hideIfUnfilled |
| 自分が狂人でないときは使わない | 38 | requireSelfRole: madman |
| 自分が霊能者でないときは使わない | 32 | requireSelfRole: medium |
| 自分が騎士でないときは使わない | 31 | requireSelfRole: knight |
| 自分が騎士のときはK系を使う | 9 | excludeSelfRoles: [knight] |
| 人狼・狂人の役職では使わない（W系を使う） | 6 | excludeSelfRoles: [werewolf, madman] |
| 上の組み合わせ（「／」区切り。役職の条件＋表示しない） | 43 | それぞれの和 |

**差し込み欄（59種、305文が使用）の初期の見込み**（ADV-06 で確定する）

- 盤面・推理・自分の知識から埋められる見込み（47種）: 占い師A、占い師B、霊能A、霊能B、対抗、対抗白先、白先、黒先、疑い先、候補A、候補B、処刑者、襲撃された人、無口な人、仲間、仲間候補、占い先、意見を変えた人、矛盾した人、宣言違反者、宣言先、実際の投票先、ライン相手A、ライン相手B、自分を疑う人、白い人、偽物候補、誘導者、次の人、次の候補、別の人、役職、色、占い色、霊能色、残り人狼数、初期人狼数、確定黒数、吊り数、余裕、生存者数、人数、生存者、グレー一覧、白一覧、護衛履歴、確定情報
- 埋められない見込み（12種。差し込みなしの文を使う）: 理由、状況要約、違い、前の発言、前の意見、今の意見、争点、話題、確認点、要点、結論、本意
- 差し込みなしの文が空の93文は、すべて「差し込み欄が埋まらないときは表示しない」指定と一致する

### B.2 CPU セリフライブラリ v2（男女別）

- 1,480文、300セット（L-001〜L-300）。版は v1 が920、v2 が560。監修者・承認日はすべて空
- （セット×性格×性別）でちょうど1文。1セットは1カテゴリ・1状況タグ・1使える役職
- 状況タグは299種（「ユーザーに疑われた」だけが L-121 と L-288 の2セットにある）

**性格×性別（シート「集計」）**

| 性格 | 兼用 | 男性 | 女性 | 計 |
|---|---|---|---|---|
| 穏やか | 300 | 0 | 0 | 300 |
| 強気 | 57 | 243 | 243 | 543 |
| 慎重 | 300 | 0 | 0 | 300 |
| おしゃべり | 263 | 37 | 37 | 337 |
| 計 | 920 | 280 | 280 | 1,480 |

男性・女性の CPU が使える文は、それぞれ1,200。

**カテゴリ（24種）とセット数、状況判定のタスク**

| カテゴリ | セット数 | タスク |
|---|---|---|
| 朝の反応・処刑反応・勝敗・遺言 | 14・8・8・8 | CPU-05 |
| 役職CO・結果報告 | 16・16 | CPU-06 |
| 投票宣言・進行提案・占い先希望 | 10・12・6 | CPU-07 |
| 疑い・庇い・同調 | 31・12・10 | CPU-08 |
| 質問・回答・反論 | 28・20・15 | CPU-09 |
| 真贋考察・ライン考察・内訳考察・まとめ・意見変更・保留 | 12・8・8・10・8・8 | CPU-10 |
| ユーザーへの反応・雑談・反応・パワープレイ | 12・17・3 | CPU-11 |

**使える役職（9種）の構造化**

| 元の値 | 文の数 | 構造化 |
|---|---|---|
| 誰でも | 1,228 | 制限なし |
| 占い師（本物・騙り） | 112 | actingAs: seer（本物でも騙りでもよい） |
| 霊能者（本物・騙り） | 46 | actingAs: medium |
| 騎士（本物・騙り） | 31 | actingAs: knight |
| 人狼 | 22 | trueRoles: [werewolf] |
| 人狼・狂人 | 20 | trueRoles: [werewolf, madman] |
| 狂人 | 11 | trueRoles: [madman] |
| 占い師（騙り） | 5 | actingAs: seer, fakeOnly |
| 占い師以外 | 5 | notActingAs: seer |

**差し込み欄（6種）**: {対象}772・{対象2}142・{数}15・{色}14・{役職}11・{対象3}5。敬称は本文に含まれる（{対象}を使う文のうち483文が「{対象}さん」。強気は呼び捨て）。

### B.3 性格の数値（シート「性格の言い回し」）

| 項目 | 穏やか | 強気 | 慎重 | おしゃべり |
|---|---|---|---|---|
| 1ラウンドの発言確率 | 0.5 | 0.6 | 0.4 | 0.8 |
| 疑いを口にするしきい値（人狼度） | 40%以上 | 25%以上 | 40%以上かつ根拠2つ以上 | 30%以上 |
| 意見の変えやすさ | 変えやすい（多数派に合わせる） | 変えにくい | 新しい確定情報があれば変える | 変えやすい（その場の印象） |
| 人狼のときに占い師を騙る割合 | 20% | 60% | 30% | 40% |
| 狂人のときに騙る割合 | 50% | 80% | 50% | 70% |
| 読み上げの声（目安） | やや低め・ゆっくり | 低め・ふつう | ふつう・ややゆっくり | 高め・速め |
| チャットの色（目安） | 緑 | 赤 | 青 | 橙 |
| 男女の扱い | 兼用 | 男女で分ける（一部は兼用） | 兼用 | 「ぼく」を使う文だけ男女で分ける |

---

## 更新履歴

- 2026-12-20: 初版
- 2026-12-20: BASE-01 を完了。§1 のロゴの色の記載を訂正
