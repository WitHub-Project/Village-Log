# ui（画面）

表示と操作の受け付けだけを行い、ロジックを持たない。状態は app から Signals で受け取る（設計 2.1・10）。

| フォルダ | 責務 |
| --- | --- |
| `screens/` | ホーム、ソロの設定と対戦、リアルの設定とプレイ、盤面、ログ、振り返り、設定 |
| `seatmap/` | 座席マップと方向スワイプ（SVG と Pointer Events） |
| `components/` | ボタン・シート・カードなどの部品 |

## 使ってよいもの

- app の公開関数と Signals、ui の中のモジュール
- domain・storage・workers を直接読み込まない
