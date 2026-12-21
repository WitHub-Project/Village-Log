# ADR 0016: witcore 0.2.0 を先に取り込む（型と採点）

- 状態: 採用
- 日付: 2026-12-21
- 関係するタスク: TV-05, EXT-01〜EXT-06, ADV-07

## 背景

共通ライブラリ witcore（`WitHub-Project/Wit-Core`）に、採点・埋め込み・音声認識の初版（0.2.0）ができた。計画の TV-05 は 1.0.0 が GitHub Packages に公開されてから取り込むことにしていたが、利用者の依頼で、寄り添いノート（Wit-Welfare）と同じ共通ライブラリに先にそろえる。

## 決定

- まとめたファイル `vendor/withub-project-witcore-0.2.0.tgz` をリポジトリに入れて読む（`file:`）。Wit-Core の `f45ca99` から作ったもので、寄り添いノートと同じファイル
- `src/domain/ports/witcore.ts` は、写した型をやめて witcore の型の再輸出にする
- アドバイスの順位づけは witcore の `rank` を使い、domain の参照実装（`referenceRank`）は消す
- ゲームの記録の `versions.aiCore` には、つないだ witcore の版を入れる（これまでは `fake`）
- フェイクの埋め込みは、witcore のモデルに合わせて256次元にする（DEC-02）
- 音声認識と埋め込みの本物は、まだつながない。モデル（音声認識は約160MB）の配信元（DEC-03）が決まっていないことと、メモリの少ない端末での扱い・マイクの取り込みが要るため（REAL-11・NLU-06・TV-06）

## 理由

- GitHub Packages から取ると、CI・Workers Builds・Dependabot のすべてに読み取り用のトークンが要り、置くまで本番のビルドが止まる。ファイルなら今のまま通り、中身はロックファイルのハッシュで確かめられる
- 同じ点の候補の並べ方は witcore の方が偏りにくい（末尾だけが違う id で、特定の候補が先に来ない）

## 影響

- 同じシードでも、点が同じアドバイスの選ばれ方が変わる。点の付け方は変わらない。再現テストの正解ファイルを作り直し、変わったのがアドバイスだけ（事実・セリフ・推理・勝敗は同じ）であることを確かめた
- 版を上げるときは、Wit-Core で `pnpm build && pnpm pack` した tgz を `vendor/` に置き、`package.json` のファイル名を変えて `pnpm install` し、`pnpm replay:update` の差分を確かめる
- Dependabot は `file:` の依存を上げない。GitHub Packages に公開したら `"@withub-project/witcore": "<版>"` に戻す（TV-05 の残り）
