import type { GameId } from '@domain/types';
import { SCHEMA_VERSION, type SealedSecret, type SecretKind, type VillageLogDb } from './schema';

/**
 * ソロの秘匿情報の暗号化（STO-02。PLAN §3.3(1)、設計 9・11.4、ADR 0008）。
 * ゲームごとに取り出し不可の AES-GCM（256bit）鍵を作り、CryptoKey のまま gameKeys に置く。
 * 書き込みごとに96bitの IV。追加認証データ（AAD）にゲーム ID・種類・スキーマ版を入れ、
 * 改ざんや別のゲーム・別の種類への付け替えを復号の失敗にする。終了時に平文へ戻して鍵を消す。
 */
export class SecretVaultError extends Error {
  override name = 'SecretVaultError';
}

const aadOf = (gameId: GameId, kind: SecretKind, schemaVersion: number) =>
  new TextEncoder().encode(`village-log|${gameId}|${kind}|${schemaVersion}`);

export interface SecretVault {
  /** 鍵がなければ作る。 */
  ensureKey(gameId: GameId): Promise<void>;
  /** 値を暗号化して保存する（同じ種類は上書き）。 */
  seal(gameId: GameId, kind: SecretKind, value: unknown): Promise<void>;
  /** 値を読む（終了後は平文をそのまま返す）。ないときは undefined。改ざんなどは SecretVaultError。 */
  open<T>(gameId: GameId, kind: SecretKind): Promise<T | undefined>;
  /** 終了時: すべて復号して平文で保存し直し、鍵を消す。開いた値を返す。 */
  reveal(gameId: GameId): Promise<Partial<Record<SecretKind, unknown>>>;
}

export function createSecretVault(db: VillageLogDb): SecretVault {
  const keyOf = async (gameId: GameId) => {
    const r = await db.gameKeys.get(gameId);
    if (!r) throw new SecretVaultError(`ゲーム ${gameId} の鍵がない`);
    return r.key;
  };
  const decrypt = async (key: CryptoKey, r: SealedSecret) => {
    try {
      const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: r.iv, additionalData: aadOf(r.gameId, r.kind, r.schemaVersion) },
        key,
        r.data,
      );
      return JSON.parse(new TextDecoder().decode(plain)) as unknown;
    } catch (e) {
      if (e instanceof SyntaxError) throw new SecretVaultError(`${r.gameId}/${r.kind} の中身が JSON でない`);
      throw new SecretVaultError(`${r.gameId}/${r.kind} を復号できない（改ざんか付け替え）`);
    }
  };
  return {
    async ensureKey(gameId) {
      if (await db.gameKeys.get(gameId)) return;
      const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
        'encrypt',
        'decrypt',
      ]);
      await db.gameKeys.add({ gameId, key });
    },
    async seal(gameId, kind, value) {
      const key = await keyOf(gameId);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: aadOf(gameId, kind, SCHEMA_VERSION) },
        key,
        new TextEncoder().encode(JSON.stringify(value)),
      );
      await db.gameSecrets.put({ gameId, kind, iv, data, schemaVersion: SCHEMA_VERSION });
    },
    async open<T>(gameId: GameId, kind: SecretKind) {
      const r = await db.gameSecrets.get([gameId, kind]);
      if (!r) return undefined;
      // 取り出した記録のゲームと種類が、求めたものと違えば付け替え
      if (r.gameId !== gameId || r.kind !== kind) throw new SecretVaultError('記録の付け替え');
      if ('plain' in r) return r.plain as T;
      return (await decrypt(await keyOf(gameId), r)) as T;
    },
    async reveal(gameId) {
      const records = await db.gameSecrets.where('gameId').equals(gameId).toArray();
      const sealed = records.filter((r): r is SealedSecret => !('plain' in r));
      const out: Partial<Record<SecretKind, unknown>> = {};
      for (const r of records) if ('plain' in r) out[r.kind] = r.plain;
      if (sealed.length) {
        const key = await keyOf(gameId);
        for (const r of sealed) out[r.kind] = await decrypt(key, r);
      }
      await db.transaction('rw', db.gameSecrets, db.gameKeys, async () => {
        for (const [kind, plain] of Object.entries(out) as [SecretKind, unknown][])
          await db.gameSecrets.put({ gameId, kind, plain, schemaVersion: SCHEMA_VERSION });
        await db.gameKeys.delete(gameId);
      });
      return out;
    },
  };
}
