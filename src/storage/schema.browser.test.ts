import { afterEach, describe, expect, it } from 'vitest';
import { factId, gameId, playerId, type Knowledge, type Regulation } from '@domain/types';
import {
  appendFacts,
  DB_NAME,
  deleteGame,
  factsOf,
  factsOn,
  getSetting,
  loadGame,
  openDb,
  playersOf,
  putSetting,
  recordSoloResult,
  saveGame,
  SCHEMA_VERSION,
  STORES_V1,
  utterancesOn,
  type FactRecord,
  type SealedSecret,
  type VillageLogDb,
} from './schema';

const opened: VillageLogDb[] = [];
async function freshDb(): Promise<VillageLogDb> {
  const db = await openDb(`test-${crypto.randomUUID()}`);
  opened.push(db);
  return db;
}
afterEach(async () => {
  for (const db of opened.splice(0)) {
    db.close();
    await db.delete();
  }
});

const G = gameId('g1');
const H = gameId('g2');
const A = playerId('A');
const B = playerId('B');
const regulation: Regulation = {
  id: 'v5',
  name: '5人村',
  roles: { villager: 2, seer: 1, medium: 0, knight: 0, werewolf: 1, madman: 1 },
  firstNightSeer: 'random-white',
  firstNightAttack: false,
  consecutiveGuard: false,
  runoffTie: 'none',
  villagersNeverLie: true,
};
const fact = (id: string, g: typeof G, day: number, by = A): FactRecord => ({
  id: factId(id),
  gameId: g,
  day,
  at: day * 1000,
  status: 'confirmed',
  fact: { kind: 'co', day, by, role: 'seer' },
});

describe('IndexedDB のスキーマ v1（STO-01）', () => {
  it('DB 名は village-log、版1で、設計 9 のストアと gameSecrets・gameKeys がある', async () => {
    expect(DB_NAME).toBe('village-log');
    const db = await freshDb();
    expect(db.verno).toBe(SCHEMA_VERSION);
    expect(db.tables.map((t) => t.name).sort()).toEqual(Object.keys(STORES_V1).sort());
    expect(db.facts.schema.primKey.auto).toBe(true);
    expect(db.players.schema.primKey.keyPath).toEqual(['gameId', 'id']);
  });

  it('ゲームと参加者を型つきで読み書きする', async () => {
    const db = await freshDb();
    await saveGame(db, {
      id: G,
      pillar: 'solo',
      mode: 'battle',
      regulation,
      you: A,
      difficulty: 'normal',
      startedAt: 1,
      status: 'playing',
    });
    await db.players.bulkPut([
      { gameId: G, id: A, name: 'あなた' },
      { gameId: G, id: B, name: 'アリス', characterId: 'alice', personality: 'chatty', gender: 'female' },
      { gameId: H, id: A, name: '別のゲーム' },
    ]);
    expect((await loadGame(db, G))?.regulation).toEqual(regulation);
    expect((await playersOf(db, G)).map((p) => p.name).sort()).toEqual(['あなた', 'アリス']);
  });

  it('事実は追加の順で返し、日ごとにも引ける。同じ ID は二度入らない', async () => {
    const db = await freshDb();
    await appendFacts(db, [fact('f1', G, 1), fact('f2', G, 2), fact('f3', H, 1), fact('f4', G, 2, B)]);
    expect((await factsOf(db, G)).map((f) => f.id)).toEqual(['f1', 'f2', 'f4']);
    expect((await factsOn(db, G, 2)).map((f) => f.id)).toEqual(['f2', 'f4']);
    await expect(appendFacts(db, [fact('f1', G, 3)])).rejects.toThrow();
  });

  it('発言・推理のスナップショット・知識・設定・戦績', async () => {
    const db = await freshDb();
    await db.utterances.bulkPut([
      { id: 'u2', gameId: G, day: 1, at: 20, speakerStatus: 'unknown', text: 'だれ？' },
      { id: 'u1', gameId: G, day: 1, at: 10, speaker: A, speakerStatus: 'known', lineId: 'L-001-A' },
    ]);
    expect((await utterancesOn(db, G, 1)).map((u) => u.id)).toEqual(['u1', 'u2']);
    expect(await db.utterances.where('speakerStatus').equals('unknown').count()).toBe(1);
    await db.inferences.put({ gameId: G, day: 1, seq: 0, at: 5, snapshot: { wolf: { A: 0.4 } } });
    expect(await db.inferences.get([G, 1, 0])).toMatchObject({ snapshot: { wolf: { A: 0.4 } } });
    const knowledge: Knowledge = { self: A, role: 'villager', privateResults: [] } as unknown as Knowledge;
    await db.knowledge.put({ gameId: G, holder: A, knowledge });
    expect((await db.knowledge.get([G, A]))?.knowledge).toEqual(knowledge);
    expect(await getSetting(db, 'retentionDays', 90)).toBe(90);
    await putSetting(db, 'retentionDays', 30);
    expect(await getSetting(db, 'retentionDays', 90)).toBe(30);
    await recordSoloResult(db, 'seer', 'normal', true);
    await recordSoloResult(db, 'seer', 'normal', false);
    expect(await db.soloStats.get(['seer', 'normal'])).toEqual({
      role: 'seer',
      difficulty: 'normal',
      games: 2,
      wins: 1,
    });
    await db.content.put({
      kind: 'rules',
      version: '1.0.0',
      sha256: 'x',
      data: {},
      embeddings: { model: 'm1', vectors: [new Float32Array([1, 2])] },
    });
    const content = await db.content.get(['rules', '1.0.0']);
    expect(content?.embeddings?.vectors[0]).toEqual(new Float32Array([1, 2]));
  });

  it('取り出し不可の CryptoKey をそのまま保存し、読み出した鍵で復号できる（3エンジン）', async () => {
    const db = await freshDb();
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
      'decrypt',
    ]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode('秘密'));
    await db.gameKeys.put({ gameId: G, key });
    await db.gameSecrets.put({ gameId: G, kind: 'roles', iv, data, schemaVersion: SCHEMA_VERSION });
    db.close();
    await db.open();
    const stored = (await db.gameKeys.get(G))!.key;
    expect(stored.extractable).toBe(false);
    const secret = (await db.gameSecrets.get([G, 'roles'])) as SealedSecret;
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: secret.iv }, stored, secret.data);
    expect(new TextDecoder().decode(plain)).toBe('秘密');
  });

  it('ゲームを消すと、紐づく全ストアから消える（ほかのゲームは残る）', async () => {
    const db = await freshDb();
    for (const g of [G, H]) {
      await saveGame(db, {
        id: g,
        pillar: 'real',
        mode: 'assist',
        regulation,
        startedAt: 1,
        status: 'ended',
      });
      await db.players.put({ gameId: g, id: A, name: 'x' });
      await appendFacts(db, [fact(`f-${g}`, g, 1)]);
      await db.gameSecrets.put({
        gameId: g,
        kind: 'seed',
        iv: new Uint8Array(12),
        data: new ArrayBuffer(4),
        schemaVersion: 1,
      });
    }
    await putSetting(db, `boardMemo:${G}`, 'memo');
    await putSetting(db, `boardMemo:${H}`, 'keep');
    await putSetting(db, 'userLevel', 'beginner');
    await deleteGame(db, G);
    expect(await getSetting(db, `boardMemo:${G}`, undefined)).toBeUndefined();
    expect(await getSetting(db, `boardMemo:${H}`, undefined)).toBe('keep');
    expect(await getSetting(db, 'userLevel', undefined)).toBe('beginner');
    expect(await loadGame(db, G)).toBeUndefined();
    expect(await playersOf(db, G)).toEqual([]);
    expect(await factsOf(db, G)).toEqual([]);
    expect(await db.gameSecrets.where('gameId').equals(G).count()).toBe(0);
    expect(await loadGame(db, H)).toBeDefined();
    expect(await factsOf(db, H)).toHaveLength(1);
  });
});
