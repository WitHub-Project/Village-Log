# リリースの手順（OPS-04）

## 版番号

| もの | 版 | どこにあるか | 上げるとき |
|---|---|---|---|
| アプリ | semver（`MAJOR.MINOR.PATCH`） | `package.json` の `version` | リリースのたび。保存の形（IndexedDB のスキーマ）を変えたら MINOR 以上 |
| 推理・GM のエンジン | 整数 | `src/domain/gm/engine.ts` の `ENGINE_VERSION` | 同じ入力とシードで結果が変わるとき。`pnpm replay:update` で再現テストを作り直す |
| 配信データ | ファイルごとの `contentVersion`（semver） | `content-src/*.xlsx` → `content/*.json`・`content/manifest.json` | 文・数値を変えたら PATCH、列を足したら MINOR。アプリとは別に上げる |
| 共通ライブラリ witcore | npm の版（固定） | `package.json`（`@withub-project/witcore`）と `vendor/` の tgz | tgz を差し替える（ADR 0016）。公開後は Dependabot の PR（OPS-01）で上げる |
| データベースのスキーマ | 整数 | `src/storage/schema.ts` の `SCHEMA_VERSION` | ストアや索引を変えたら。移行を `MIGRATIONS` に足し、STO-05 の古い形の見本で確かめる |

ゲームは始めたときの版（アプリ・エンジン・配信データ・witcore）を `games.versions` に残す（STO-03）。進行中のゲームは始めたときの配信データで続け、新しい配信データは次のゲームから使う。

## 変更履歴

- コミットは `type(タスクID): 要約`。リリースのときに、前のタグからのコミットを `CHANGELOG.md` に機能・修正・配信データに分けてまとめる
- 配信データの変更は、ファイルと版ごとに「何を変えたか・監修者・承認日」を書く（REL-03）

## リリースの手順

1. `pnpm verify` と `pnpm e2e --project chromium --project webkit --project firefox` が通る
2. 配信データを変えたら `pnpm content:check --release`（draft がなく、監修者と承認日がある）
3. `package.json` の `version` を上げ、`CHANGELOG.md` を書く。依存を変えたら `pnpm licenses:notices` で `public/THIRD_PARTY_NOTICES.txt`（第三者ライセンスの表記。設定の画面から開く）を作り直す
4. `git tag v<版>` を付けて main に push する。Cloudflare Pages（DEC-04）が main を配信する
5. 本番の URL で、ヘッダー（`docs/hosting.md`）とオフラインでの起動を確かめる
6. Service Worker は待機し、利用者の次の起動で新しい版に切り替わる（対局中は切り替えない。REL-02）

## 戻し方

- **アプリ**: Cloudflare Pages の管理画面で前のデプロイに戻す（すぐ効く）。そのうえで原因のコミットを `git revert` して main に push する。IndexedDB のスキーマを上げた版は戻せない（ブラウザは古い版でデータベースを開けない）ので、スキーマを変える版は特に慎重に出す
- **witcore**: `package.json` の版を前の版に戻して `pnpm install`、`pnpm replay:update` の差分がないこと（推理とセリフは埋め込みを使わない。ADR 0006）と `pnpm verify` を確かめてリリースする。モデルのキャッシュは版ごとなので、前の版のモデルを読み直す
- **配信データ**: 利用者の端末は「いちばん新しい版」を使うので、古い版の番号のまま戻しても切り替わらない。戻したい中身で **版を1つ上げて** 出し直す（例: 1.2.0 が悪ければ、1.1.0 の中身を 1.2.1 として出す）。進行中のゲームは始めたときの版のまま続く
