import { afterEach, describe, expect, it } from 'vitest';
import { gameId } from '@domain/types';
import { openDb, type SealedSecret, type VillageLogDb } from './schema';
import { createSecretVault, SecretVaultError } from './secret-vault';

const opened: VillageLogDb[] = [];
async function setup() {
  const db = await openDb(`vault-${crypto.randomUUID()}`);
  opened.push(db);
  return { db, vault: createSecretVault(db) };
}
afterEach(async () => {
  for (const db of opened.splice(0)) {
    db.close();
    await db.delete();
  }
});

const G = gameId('g1');
const H = gameId('g2');
const roles = { A: 'werewolf', B: 'seer', C: 'villager' };

describe('秘匿情報の暗号化（STO-02）', () => {
  it('暗号化して保存し、開き直した DB からも読める。暗号文に平文は含まれない', async () => {
    const { db, vault } = await setup();
    await vault.ensureKey(G);
    await vault.ensureKey(G); // 2回目は何もしない
    await vault.seal(G, 'roles', roles);
    await vault.seal(G, 'seed', 12345);
    db.close();
    await db.open();
    expect(await vault.open(G, 'roles')).toEqual(roles);
    expect(await vault.open(G, 'seed')).toBe(12345);
    expect(await vault.open(G, 'knowledge')).toBeUndefined();
    const raw = (await db.gameSecrets.get([G, 'roles'])) as SealedSecret;
    expect(raw.iv.byteLength).toBe(12);
    expect(new TextDecoder().decode(raw.data)).not.toContain('werewolf');
    expect((await db.gameKeys.get(G))!.key.extractable).toBe(false);
  });

  it('書き込みごとに IV が変わる', async () => {
    const { db, vault } = await setup();
    await vault.ensureKey(G);
    await vault.seal(G, 'roles', roles);
    const first = ((await db.gameSecrets.get([G, 'roles'])) as SealedSecret).iv;
    await vault.seal(G, 'roles', roles);
    const second = ((await db.gameSecrets.get([G, 'roles'])) as SealedSecret).iv;
    expect([...first]).not.toEqual([...second]);
  });

  it('改ざん・別のゲームへの付け替え・別の種類への付け替えは復号に失敗する', async () => {
    const { db, vault } = await setup();
    await vault.ensureKey(G);
    await vault.ensureKey(H);
    await vault.seal(G, 'roles', roles);
    const raw = (await db.gameSecrets.get([G, 'roles'])) as SealedSecret;

    // 1バイト書き換える
    const bytes = new Uint8Array(raw.data.slice(0));
    bytes[0] = bytes[0]! ^ 1;
    await db.gameSecrets.put({ ...raw, data: bytes.buffer });
    await expect(vault.open(G, 'roles')).rejects.toBeInstanceOf(SecretVaultError);

    // 別のゲームへ付け替える（H の鍵で開こうとする）
    await db.gameSecrets.put({ ...raw, gameId: H });
    await expect(vault.open(H, 'roles')).rejects.toThrow('復号できない');

    // 同じ鍵のまま、ゲーム ID を変える（鍵ごと付け替える）
    await db.gameKeys.put({ gameId: H, key: (await db.gameKeys.get(G))!.key });
    await expect(vault.open(H, 'roles')).rejects.toThrow('復号できない');

    // 別の種類へ付け替える
    await db.gameSecrets.put({ ...raw, kind: 'seed' });
    await expect(vault.open(G, 'seed')).rejects.toThrow('復号できない');

    // 元のままなら開ける
    await db.gameSecrets.put(raw);
    expect(await vault.open(G, 'roles')).toEqual(roles);
  });

  it('鍵がなければ保存も読み出しもできない', async () => {
    const { vault } = await setup();
    await expect(vault.seal(G, 'roles', roles)).rejects.toThrow('鍵がない');
  });

  it('終了時に平文へ戻し、鍵を消す。以後は鍵なしで読める', async () => {
    const { db, vault } = await setup();
    await vault.ensureKey(G);
    await vault.seal(G, 'roles', roles);
    await vault.seal(G, 'nightActions', [{ day: 1, kind: 'attack', target: 'C' }]);
    const revealed = await vault.reveal(G);
    expect(revealed).toEqual({ roles, nightActions: [{ day: 1, kind: 'attack', target: 'C' }] });
    expect(await db.gameKeys.get(G)).toBeUndefined();
    expect(await db.gameSecrets.get([G, 'roles'])).toMatchObject({ plain: roles });
    expect(await vault.open(G, 'roles')).toEqual(roles);
    // 2回目の reveal も平文のまま返す
    expect(await vault.reveal(G)).toEqual(revealed);
  });
});
