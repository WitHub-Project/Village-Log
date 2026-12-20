# tests

| フォルダ | 中身 |
| --- | --- |
| `e2e/` | Playwright の画面テスト |
| `contract/` | ai-core の契約テスト（フェイクと本物の両方にかける） |
| `replay/` | 再現性テストの正解ファイル |
| `fixtures/` | テスト用のデータと、lint の違反の見本 |

domain と app の単体テストは、対象のファイルの隣に `*.test.ts` として置く。
