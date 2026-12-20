# ADR-0002: domain の基本の型と、凍結した事実の型

- 状態: 採用
- 日付: 2026-12-21
- 関係するタスク: DOM-01（GAP-09）、STO-01

## 背景

事実（Fact）は IndexedDB の facts ストアに追加だけで保存し、盤面・推理・振り返り・再現テストのすべての元になる。保存を始めてから種類を変えると移行が要るので、IndexedDB の v1 を作る前に型を決めて凍結する。設計 4.1 の型には、設計 4.2 の段階の記録、非 CO の宣言、質問と回答の関係、発言回数の元がない（GAP-09）。

## 決定

`src/domain/types/` に次を置く。

| 型 | 内容 |
| --- | --- |
| `PlayerId`・`FactId`・`GameId` | string のブランド型。`playerId()` などで作る |
| `Role`・`Team`・`RoleCounts` | 付録A の名前。勝敗では狂人を人間として数える（`isWolf`） |
| `Phase` | setup・night0・morning・day・vote・runoff・execution・night・ended |
| `Regulation` | 設計 4.1 に `runoffTie`（決選も同数のとき: none＝処刑なし、random＝シード乱数）を足した |
| `Player`・`CpuProfile` | 設計 4.1 に `characterId` を足した |
| `Knowledge` | 設計 4.1。`privateResults` は占い・霊能の本当の結果と、騎士が実際に守った記録（`GuardRecord`） |
| `NightAction` | GM の秘匿ログ（襲撃・占い・護衛）。公開の事実にはしない |

事実の種類は次の15種で凍結する。

| 種類 | 由来 |
| --- | --- |
| co・coWithdraw・divine・medium・guardClaim・voteDeclare・vote・execute・attack・suddenDeath・relation・retract | 設計 4.1 |
| nonCo（非 CO の宣言） | GAP-09 |
| phase（段階の変化） | GAP-09（設計 4.2 の「段階の変化を事実として記録する」） |
| talk（発言したこと。名前を出した相手つき） | 本 ADR。盤面の発言回数・言及回数（仕様 5.1）の元 |

relation の type は suspect・defend・agree・object に、question・answer を足した（GAP-09）。

FactEntry の状態は pending・confirmed に rejected（確認待ちを却下した）を足した。確信度 `confidence` を任意で持つ。

## 理由

- 平和な朝は「morning の phase の事実があり、その日の attack がない」ことから導けるので、専用の種類を作らない（GAP-09）
- 夜の行動を公開の事実にすると、ソロで盤面から本当の役職が分かってしまう。秘匿ログの型にして暗号化ストアに入れる（GAP-15）
- 発言回数を utterances から数えると、盤面が事実だけから作れなくなり、増分更新と作り直しの一致（DOM-03）が保てない。発言ごとに talk の事実を1件足す
- 盤面（Board）の型は畳み込みと一緒に `src/domain/board/` に置く（DOM-03）

## 影響

- 事実の種類を変えるときは、この ADR を更新し、IndexedDB のスキーマの版を上げて移行を書く（STO-05）
- `types.test.ts` の型テストが種類の一覧を固定している
