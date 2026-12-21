# workers（Web Worker の入り口）

重い処理を画面と別のスレッドで動かす（設計 2.2）。

| Worker | 担当 | 起動 |
| --- | --- | --- |
| `speech.worker.ts` | 録音・発話区間の検出・文字起こし（witcore/speech） | 音声入力の画面を開いたとき |
| `brain.worker.ts` | 発言の分類と抽出、推理、アドバイスの採点 | ゲーム開始時 |
| `cpu.worker.ts` | ソロの CPU の判断 | ソロの開始時 |

## 使ってよいもの

- domain と witcore
- storage には依存しない（秘匿状態は app/solo が持ち、必要な Knowledge をその都度渡す。DEC-06）
- 通信は Comlink の薄い包み（`client.ts`）を通し、渡すのは事実と結果だけにする。音声は speech Worker の外に出さない
