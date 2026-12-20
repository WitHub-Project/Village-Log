# storage（端末内の保存）

IndexedDB（Dexie）のスキーマ・読み書き・移行と、ソロの秘匿情報の暗号化（Web Crypto の AES-GCM。`secret-vault.ts`）を置く（設計 9、PLAN §3.3）。

## 使ってよいもの

- Dexie、Web Crypto、domain の**型**
- 画面・app・workers には依存しない
