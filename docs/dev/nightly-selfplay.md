# 毎晩の自動対戦の手順書

CPU 同士の自動対戦の結果を読み、会話か戦い方の弱いところを1つ直して、確かめるまでの手順（CPU-17・ADR 0024）。
この文書とリポジトリだけで進められるように書く。

回すのは、2027-01-07 の夜までは毎晩、01-10 からは毎週日曜の1回（利用者の希望。2026-12-27）。日曜だけのときは、以下の「1晩」「毎晩」を、その1回のことと読む。

## 約束

- **main に入れない。** main に入ると、そのまま https://village-log.withub.jp に公開される。毎回、前後の比べを利用者に見せて、了承をもらってから入れる
- 1晩に直すのは1つのこと。2つ直すと、どちらが効いたか分からない
- 良くなったと言うのは、同じシードの前後の比べで ＊（95%）が付いたものだけ。＊のない差は「変わったとは言えない」と書く
- 数字のためのごまかしをしない。CPU を黙らせる、測り方を直す側に合わせて変える、テストを消す・飛ばす、のどれもしない。指標（`eval/selfplay/metrics.ts`）を直したら、直す前のコードも測り直す
- 直すところがない、または試して良くならなかった晩は、何も変えずに終わってよい。試したことは `docs/tuning-log.md` に残す
- CPU のセリフは作文しない。`content-src/*.xlsx` にある定型文から選ぶだけ。`content/*.json` は手で編集しない
- 画面に出す人狼度・リアル支援・アドバイスの計算（`content/rules.v1.json`・`src/domain/inference/`）は、CPU 同士の結果だけを理由に変えない

## 1. 準備

```
git fetch origin && git switch main && git pull
git branch -r --list 'origin/task/CPU-*'      # 了承を待っている前の晩のブランチがないか
```

了承待ちのブランチがあれば、新しいブランチはそこから切る（main から切ると、直しがぶつかる）。

npm から取ってこられる場所では `pnpm install --frozen-lockfile`。取ってこられない場所では、Node 24 だけで動く次の入口を使う（以下 `pnpm selfplay` は `$RUN eval/selfplay/cli.ts` と読み替える）。

```
export PATH=/opt/node24/bin:$PATH             # Node 24 の場所。node --version が 24 なら不要
RUN="node --no-warnings --import ./scripts/offline/register.mjs"
$RUN eval/selfplay/cli.ts --games 20          # 動くことの確かめ
```

## 2. 対戦を回す

```
$RUN eval/selfplay/cli.ts --games 1000 --preset all --difficulty all --seed nightly --assert --out /tmp/before.json | tee /tmp/before.md
```

- 8構成（5〜12人村）×3難易度で24,000戦。CPU が4つの環境で10〜15分ほど
- `--seed nightly` は日本時間の日付から決まる。同じ日なら、直した後も同じ対戦になる
- 破綻（止まる・例外・必ず話すはずの文がない）が1件でもあれば失敗する。**破綻はほかのどれよりも先に直す**。表の下にシードと内容が出る
- 9人村・12人村の村の勝率が35〜65%から外れても失敗する

GitHub Actions の「自動対戦の見張り」（`selfplay-nightly.yml`）も、週に1回（日曜 2:30）main で同じものを回し、同じ表をログに出す。手元で回せないときは手動で起動して、ログの表を読めばよい。

```
gh api -X POST repos/WitHub-Project/Village-Log/actions/workflows/selfplay-nightly.yml/dispatches -f ref=<ブランチ>
gh api repos/WitHub-Project/Village-Log/actions/runs/<実行>/jobs --jq '.jobs[].id'
gh api repos/WitHub-Project/Village-Log/actions/jobs/<ジョブ>/logs
```

## 3. 読む

数字を先に見て、次に会話を読む。

1. 表の「向き」と逆に悪いもの、難易度の順がおかしいもの、`docs/tuning-log.md` の前回から ＊ 付きで悪くなったものを拾う
2. 「不自然な発言の内訳」の多い順を見る
3. 会話を6戦以上読む。難易度と人数を混ぜる

```
$RUN eval/selfplay/transcript.ts --preset 9 --difficulty hard --seed <シード>
```

読むときに見ること:

- 会話: 前の人の話を受けているか。聞かれたことに答えているか。起きていないことに触れていないか。同じ文・同じ口ぶりが続かないか。性格が出ているか
- 戦い方: その人が知っている情報で、いちばん損の少ない投票・占い・護衛・襲撃・名乗りになっているか。言ったことと投票が合っているか。残り人数と吊り数を見ているか

直す候補は「数字に出ていて、会話でも確かめられ、直す場所が分かる」ものから1つ選ぶ。`docs/tuning-log.md` の「次に見ること」も候補になる。数字に出ない不自然さを見つけたら、先に指標を足して測る。

## 4. 直す

`git switch -c task/CPU-17-nightly-<日付>`（前の晩のブランチを引き継ぐときは、その先に続ける）。

| 直すもの | 場所 |
| --- | --- |
| 次にだれが話すか | `src/domain/cpu/talk.ts` |
| 何の話題か・だれに | `src/domain/cpu/intent.ts`（返事と自分から出す話題）・`reaction.ts`（直前の発言への反応）、会話の流れは `conversation.ts` |
| その文を言ってよい場面か | `src/domain/cpu/situations/`（セットごとの判定） |
| 同じ文を避ける、文の選び方 | `src/domain/cpu/lines.ts` |
| 投票・占い・護衛・襲撃・名乗り・騙り | `src/domain/cpu/policy.ts` |
| だれをどれだけ怪しむか（CPU だけ） | `src/domain/cpu/view.ts` |
| 難易度の差 | `src/domain/cpu/difficulty.ts` |
| 性格ごとの話し方（話題・反応・文の好み） | `src/domain/cpu/temperament.ts` |

CPU は、自分が知るはずのないこと（ほかの人の本当の役職・夜の行動）を判断に使わない。domain の決まり（`CLAUDE.md`）を守る。直した関数の隣のテストに、直したことの確かめを足す。

## 5. 比べる

途中の試しは 200〜300戦・気になる構成だけで十分。決めたら、2 と同じシードで全部を回す。

```
$RUN eval/selfplay/cli.ts --games 1000 --preset all --difficulty all --seed nightly --compare /tmp/before.json --assert --out /tmp/after.json | tee /tmp/after.md
$RUN eval/selfplay/cli.ts --games 300 --preset 9 --versus
```

（日付をまたぐときは、`--seed nightly` の代わりに 2 の表の下に出たシードの数を渡す）

出してよい条件:

- 破綻0件、9人村・12人村の勝率35〜65%
- 直したかった指標が ＊ 付きで良くなり、ほかの指標が ＊ 付きで大きく悪くなっていない
- `--versus` で、同じ人狼を相手に村の強さが 初級 < 中級 で、上級が中級よりはっきり弱くなっていない
- 直した後の会話も6戦以上読み、数字のとおりに良くなっている

満たさなければ、もとに戻すか、直し方を変える。

## 6. テスト

```
$RUN scripts/offline/test.mjs                 # CPU・自動対戦・再現テスト（npm が使えない場所）
pnpm verify                                   # npm が使える場所
```

- 再現テスト（`tests/replay`）は CPU の判断が変わると必ず失敗する。変わった理由が今回の直しだと確かめてから `pnpm replay:update`（なければ `$RUN scripts/replay-update.ts`）で作り直す
- 記録を残す: `docs/tuning-log.md` に、日付・シード・直したこと・前後の表・試して使わなかったこと・次に見ること。設計の判断をしたら `docs/adr/`
- 1コミット（`feat(CPU-17): …`）でブランチに push し、CI を1回回す。CI は1回およそ13分の実行時間を使うので、候補が決まり、記録まで書き終えてから回す（通ったコミットをそのまま main に入れると、main ではテストを省ける。ADR 0026）

```
gh api -X POST repos/WitHub-Project/Village-Log/actions/workflows/ci.yml/dispatches -f ref=<ブランチ>
gh api "repos/WitHub-Project/Village-Log/actions/runs?branch=<ブランチ>&per_page=3" --jq '.workflow_runs[] | [.id,.status,.conclusion] | @tsv'
```

## 7. 報告する

利用者に、次を短い日本語で伝えて、「main に入れて公開してよいか」を聞いて止まる。

- 何が不自然だったか・損だったかと、どう直したか（会話の例を前後で1つ）
- 良くなった数字（＊付きだけ）と、変わらなかった・悪くなった数字
- 9人村・12人村の勝率と、CI の結果

了承をもらったら、main に1コミットで入れ（`git push origin <コミット>:main`）、main の CI と公開を確かめる。了承がなければブランチに置いたままにし、次の晩はそこから続ける。

## 必要なもの

- このリポジトリの読み書き（ブランチの push、Actions の起動とログの読み取り）。共通ライブラリ witcore は `vendor/` に入っているので、ほかのリポジトリは要らない
- Node 24。npm は、なくても 6 の CI までは進められる
- 秘密の値は要らない。対戦は通信しない

## どこで回すか・掛かるもの

対戦も直しも、毎晩の新しい Claude のセッションが、手元の環境で行う。結果を読んで直すには会話を読む必要があり、直した後にもう一度同じ対戦を回すので、対戦だけを GitHub Actions に分けても手間は減らない。

2026-12-22 に測った時間:

| すること | どこで | 1回 | 1か月 |
| --- | --- | --- | --- |
| 24,000戦（直す前と後で2回） | 手元（CPU 4つ） | 約9分 × 2（12-23 に測り直し） | GitHub Actions の時間は0分 |
| CI（候補ができた晩だけ、ブランチで1回） | GitHub Actions | 約13分 | 毎晩なら約390分 |
| CI（main に入れた日） | GitHub Actions | 1分（ブランチで通ったコミットそのもののとき。違えば約13分） | 入れた回数 × 1分 |
| 自動対戦の見張り（週1回） | GitHub Actions | 約16分 | 約70分（毎晩回すと約480分） |

非公開のリポジトリで無料で使えるのは、GitHub の無料プランで月2,000分、Pro で月3,000分（ほかの作業の CI と合わせて）。
使い切ると、支払い方法を登録していなければ翌月まで Actions が止まり、登録していれば1分0.006ドルが掛かる。
開発が続く日は CI だけで1日200〜300分使うことがあるので、毎晩の作業では CI を1晩に1回までにする。
