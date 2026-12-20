# Village Log

**VILLAGE LOG — WEREWOLF GAME STRATEGY**

人狼ゲームを一人で CPU と遊べる「ソロプレイ」と、対面の人狼ゲームを端末で支える「リアル支援・攻略」の、2本柱のブラウザアプリ（PWA）。推理・発言の理解・アドバイスはすべて端末の中で動き、音声やログを外に送らない。

## 文書

| 文書 | 内容 |
| --- | --- |
| [docs/source/spec.md](docs/source/spec.md) | 仕様書（何を作るか。正は Claude Doc） |
| [docs/source/design.md](docs/source/design.md) | 設計書（どう作るか） |
| [docs/PLAN.md](docs/PLAN.md) | 開発計画（タスク・依存・完了条件） |
| [docs/adr/](docs/adr/) | 設計判断の記録 |
| [CONTRIBUTING.md](CONTRIBUTING.md) | 開発の進め方 |

## 始め方

Node.js 24 と pnpm（`package.json` の `packageManager` の版）を使う。

```bash
pnpm install
pnpm exec playwright install chromium webkit firefox
pnpm dev
```

| コマンド | 内容 |
| --- | --- |
| `pnpm dev` | 開発サーバー |
| `pnpm dev:https` | 実機確認用の HTTPS 開発サーバー |
| `pnpm verify` | lint・型検査・テスト・ビルド・サイズ検査の一式 |
| `pnpm e2e` | 画面テスト |
| `pnpm plan:next` | 次に着手できるタスク |
