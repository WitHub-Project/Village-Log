# scripts（開発用のスクリプト）

配信データの変換、画像の切り出し、ベンチマークなど、開発機と CI で動かすスクリプトを置く。tsx で TypeScript のまま動かす。

`site/` は、検索と AI に見せる本文入りのページと sitemap.xml を、ビルドのときに作る（ADR 0036）。

`offline/` は、npm から取ってこられない場所で自動対戦と単体テストを動かすための入口（`docs/dev/nightly-selfplay.md`）。
