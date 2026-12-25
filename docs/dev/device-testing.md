# 実機での確認（BASE-09）

スマートフォン・タブレットの実機から開発中のアプリを開く手順。

## なぜ HTTPS が要るか

次の API は「安全なコンテキスト」（HTTPS か `localhost`）でしか使えない。LAN の IP アドレスで開くときは HTTP では動かない。

| API | 使う場面 |
| --- | --- |
| マイク（`getUserMedia`） | リアル支援の押して話す録音（Phase 2） |
| `crypto.subtle` | ソロの秘匿情報の暗号化、配信データの SHA-256 検査 |
| `crypto.randomUUID` | ゲーム・事実の ID |
| Service Worker | PWA（オフライン動作） |
| Screen Wake Lock | 聞き取り中の画面の点灯維持 |

## 手順

1. 開発機と実機を同じ Wi-Fi につなぐ
2. 開発機で次を実行する（自己署名の証明書で `https://0.0.0.0:5173` を開く）

   ```bash
   pnpm dev:https
   ```

3. 表示される `Network: https://<開発機の IP>:5173/` を実機のブラウザで開く
4. 証明書の警告が出るので、内容を確かめて先に進む
   - iPhone・iPad（Safari）: 「詳細を表示」→「このWebサイトを閲覧」
   - Android（Chrome）: 「詳細設定」→「<IP>にアクセスする（安全ではありません）」
5. 計測ページ（TV-02）は `https://<開発機の IP>:5173/bench.html`
6. 音声入力や CPU の声（ソロの読み上げ）も試すなら、2 の前に `pnpm models:fetch` を実行しておく（約172MB。開発サーバーが `/models/` で配る。ADR 0018）

## うまくいかないとき

- Windows のファイアウォールが 5173 番の受信を止めていることがある。「Node.js」の受信を「プライベート ネットワーク」で許可する
- 開発機の IP は PowerShell の `Get-NetIPAddress -AddressFamily IPv4` か `ipconfig` で調べる
- 自己署名の証明書なので、`crypto.subtle` などは使えるが、ホーム画面への追加（PWA のインストール）は本番の証明書でしか試せない

## 実機の計測ページ（TV-02）

`pnpm dev:https` を起動し、実機のブラウザで `https://<PC の IP>:5173/bench.html` を開く。Worker 上の推理の列挙（9・12・15人村）、埋め込みの速さ（いまはフェイク。TV-05 の後は witcore の本物）、端末の情報（deviceMemory・hardwareConcurrency・crossOriginIsolated）が出る。「JSON を書き出す」で結果を保存し、`docs/perf/` に機種名を付けて置く。本番のビルドには含めない（`--mode e2e` と開発サーバーだけ）。
