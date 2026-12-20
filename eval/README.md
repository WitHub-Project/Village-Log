# eval（評価）

CPU 同士の自動対戦（`selfplay/`）と、発言の分類・抽出の評価セット（`datasets/`）を置く。練習会の音声はリポジトリに入れない（DEC-12）。

## 自動対戦（CPU-15）

```
pnpm selfplay --games 100                                   # 9人村・中級
pnpm selfplay --games 1000 --preset 9,12 --difficulty all --assert
```

全員を CPU にして対戦し、村人陣営の勝率・破綻（進行が止まる・例外・必ず話すはずの文がない）・各日の人狼度の上位に人狼が入る割合・平均日数を出す。破綻が1件でもあれば失敗し、`--assert` は勝率35〜65%も確かめる。結果は `eval/reports/selfplay-<日時>.json`（コミットしない）。

## 発言分類の初期データ（CNT-10）

`pnpm eval:dataset` で `eval/datasets/utterances.seed.jsonl` を作り、件数と分類ごとの分布を出す（`--check` は最新か確かめるだけ）。

- CPU セリフ（content/cpu-lines.v2.json）を NLU-03 の対応表で分類ラベル付きの例文にする。差し込み欄は仮の名前（アリス・ユウマ・ハナ）で埋める
- 確認用（heldout）は、分類ごとにセット単位で約2割。同じ状況の言い回し違いが学習用と確認用の両方に入らない
- アドバイス本文の「」内の発話例は、ラベルなし（`label: null`、`split: "unlabeled"`）で入れる。人がラベルを付けてから使う
- 1行の形: `{"id","text","label","source","split"}`

## 発言の抽出の評価（EVAL-01）

`pnpm eval:extraction --dataset <名前>` で `eval/datasets/<名前>.extraction.jsonl` を採点する（見本は `sample`）。結果は `eval/reports/extraction-<名前>.json`（コミットしない）。

- 1行1発言の JSONL（`//` で始まる行はコメント）。形: `{"id","transcript","reference"?,"speaker","day","lastSpeaker"?,"swipeTarget"?,"claimedRole"?,"expected":{"category","target"?,"facts":[...]}}`
- `transcript` は文字起こし（手入力の評価では打った文）、`reference` は実際に話した文。音声そのものは入れない（DEC-12）
- `expected.facts` は talk を除いた事実。関係（`relation`）以外は話し手が `by` になる。日は比べない
- 出すもの: 分類の正解率・対象の正解率・事実の適合率と再現率と F1・CER（`reference` がある行の平均）・分類の取り違え
- 名前は見本の9人（A アリス〜I ソウ）。練習会のデータは名前を置き換えてから入れる
