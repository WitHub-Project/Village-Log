import { afterEach, describe, expect, it } from 'vitest';
import { gameId } from '@domain/types';
import { FIXTURES, seedFixture } from './fixtures';
import { loadSavedGame } from './games';
import { MIGRATIONS, SCHEMA_VERSION, VillageLogDb, type Migration } from './schema';

const opened: VillageLogDb[] = [];
function track(db: VillageLogDb) {
  opened.push(db);
  return db;
}
afterEach(async () => {
  for (const db of opened.splice(0)) {
    db.close();
    await db.delete();
  }
});
const name = () => `migrate-${crypto.randomUUID()}`;

describe('スキーマの移行（STO-05）', () => {
  it('移行は版の順に並び、最後の版が今のスキーマ版。各版にフィクスチャがある', () => {
    const versions = MIGRATIONS.map((m) => m.version);
    expect(versions).toEqual([...versions].sort((a, b) => a - b));
    expect(new Set(versions).size).toBe(versions.length);
    expect(versions.at(-1)).toBe(SCHEMA_VERSION);
    for (const v of versions)
      expect(
        FIXTURES.some((f) => f.version === v),
        `v${v} のフィクスチャ`,
      ).toBe(true);
  });

  it.each(FIXTURES.map((f) => [f.version, f] as const))(
    'v%i のフィクスチャを今の版で開いて読める',
    async (_v, fixture) => {
      const n = name();
      await seedFixture(n, fixture);
      const db = track(new VillageLogDb(n));
      await db.open();
      expect(db.verno).toBe(SCHEMA_VERSION);
      const saved = (await loadSavedGame(db, gameId('fx-1')))!;
      expect(saved.log.map((e) => e.id)).toEqual(['f1', 'f2']);
      expect(saved.players).toHaveLength(2);
      expect(await db.soloStats.get(['seer', 'normal'])).toMatchObject({ games: 3, wins: 2 });
    },
  );

  it('雛形: 次の版の移行（索引の追加と書き換え）を、前の版のデータで確かめる', async () => {
    // v2 の例: games に「終了日時」の索引を足し、進行中のゲームの endedAt を 0 で埋める
    const next: Migration = {
      version: SCHEMA_VERSION + 1,
      stores: { games: 'id, pillar, startedAt, status, endedAt' },
      upgrade: (tx) =>
        tx
          .table('games')
          .toCollection()
          .modify((g: { endedAt?: number }) => {
            g.endedAt ??= 0;
          }),
    };
    const migrations = [...MIGRATIONS, next];
    const n = name();
    await seedFixture(n, FIXTURES.at(-1)!, migrations);
    const db = track(new VillageLogDb(n, migrations));
    await db.open();
    expect(db.verno).toBe(SCHEMA_VERSION + 1);
    expect(await db.games.where('endedAt').equals(0).primaryKeys()).toEqual(['fx-1']);
    expect(await db.facts.count()).toBe(2);
  });
});
