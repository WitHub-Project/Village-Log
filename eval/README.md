# eval（評価）

CPU 同士の自動対戦（`selfplay/`）と、発言の分類・抽出の評価セット（`datasets/`）を置く。練習会の音声はリポジトリに入れない（DEC-12）。

## 自動対戦（CPU-15）

```
pnpm selfplay --games 100                                   # 9人村・中級
pnpm selfplay --games 1000 --preset 9,12 --difficulty all --assert
```

全員を CPU にして対戦し、村人陣営の勝率・破綻（進行が止まる・例外・必ず話すはずの文がない）・各日の人狼度の上位に人狼が入る割合・平均日数を出す。破綻が1件でもあれば失敗し、`--assert` は勝率35〜65%も確かめる。結果は `eval/reports/selfplay-<日時>.json`（コミットしない）。
