# ADR-0036: 読み物のページに自分の URL と本文入りの HTML を持たせ、検索と AI から読めるようにする

- 状態: 採用（ADR 0001 と設計 10.1 のハッシュルーターを、読み物のページだけ変える。ADR 0032 の5の文の置き場所を変える）
- 日付: 2026-12-24
- 関係するタスク: UX-24

## 背景

利用者から、SEO と LLMO（ChatGPT・Gemini・Perplexity・Google の AI の答えで見つかり、正しく紹介されること）の対策を頼まれた。公開中のページを、JavaScript を動かさずに読むと、題名の「Village Log」のほかに何もなかった。説明・canonical・共有の画像・sitemap.xml もない。「遊び方」「役職ガイド」などは `/#/guide` のような道で、`#` の後ろは検索エンジンにとって同じ1ページなので、別のページとして載らない。

## 決定

1. **読み物の10ページに自分の URL を持たせる。** `/`・`/guide`・`/guide/solo`・`/guide/real`・`/roles`・`/about`・`/terms`・`/privacy`・`/external`・`/contact`。一覧と題名・説明は `src/app/site/pages.ts` が正
2. **ゲームと設定の画面は `/#/…` のまま。** 前からの `/#/guide` なども同じ画面を開き、アドレスを新しい URL に書き換える（`src/ui/location.ts`・`src/app/site/head.ts`）
3. **ビルドのときに、本文入りの HTML をページごとに作る。** `scripts/site`。文は画面と同じところから出す。遊び方の文は `src/app/guide-text.ts` に移した。アプリが動くと、その場所を本物の画面に取り替える。本文は1秒たってもアプリが動かないときに見え、すぐ動くときに文がちらつくことはない
4. **ホームに「Village Log とは」、「このサイトについて」に「よくある質問」を置く。** 何のサイトか・無料か・人数・役職・できないこと（オンラインの対戦）を、アプリの動きのとおりに短く書く。見える画面にない文を、検索や AI だけに見せることはしない
5. **構造化データは、サイト名・アプリの紹介・パンくずだけ。** 評価・利用者の声は書かない
6. **robots.txt は全部のクローラーに許す。** sitemap.xml の場所も書く。共有の画像（`public/brand/og.png`。`scripts/assets/og.py` で作る）と、大きな画像を出してよい印を付ける
7. **llms.txt・AI 向けの別の文・FAQ の構造化データは入れない**

## 理由

- AI のクローラーの多くは JavaScript を動かさない。OpenAI の説明では、ChatGPT の検索の答えに出るには OAI-SearchBot を断らないことが条件で、読めた中身がもとになる
- Google の生成 AI 向けの案内（2026年）は、llms.txt のような専用のファイルや特別な構造化データは要らず、ふつうの SEO と同じだとしている。効くと言える根拠がないものは足さない。FAQ の構造化データは、ふつうのサイトでは検索結果の見た目に使われない
- 全部の画面を `#` なしにする案は採らなかった。ゲームの画面は検索に出す必要がなく、ID の付いた道をサーバーで振り分ける設定も要る。対局中の戻る・続きからの動きを変えずに済む
- 画面の部品をそのままサーバーで描く方法（preact-render-to-string）は採らなかった。画面はブラウザの機能を使い、タブの中身は選んだものしか描かない。文のデータから作るほうが、部品も依存も増えない

## 影響

- 読み物のページを足すときは、`pages.ts`・`App.tsx` の Route・`analytics.ts` の SCREENS・`scripts/site/html.ts` の本文を一緒に足す
- `_headers` の `no-transform` は道ごとに書くので、一覧から全部のページに付ける（GAP-31）
- 人数・難易度・役職・できることを変えたら、`src/app/site/intro.ts` と `site-text.ts` の「よくある質問」も直す
- Service Worker は本文入りのページも保存する。オフラインでも `/guide` などが開く
- 検索や AI の答えに出るかは、相手が決める。Google Search Console と Bing Webmaster Tools への登録、Cloudflare の AI クローラーの設定の確認は人の作業（PLAN §9）

## 参考

- Google「生成 AI 機能に向けたウェブサイトの最適化」 developers.google.com/search/docs/fundamentals/ai-optimization-guide
- OpenAI「Overview of OpenAI Crawlers」 developers.openai.com/api/docs/bots
