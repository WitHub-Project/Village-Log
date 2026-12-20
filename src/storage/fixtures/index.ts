import { MIGRATIONS, VillageLogDb, type Migration } from '../schema';
import v1 from './v1.json';

/** スキーマの版ごとのフィクスチャ（STO-05）。版を上げたら、上げる前の版のフィクスチャを足す。 */
export interface Fixture {
  readonly version: number;
  readonly stores: Readonly<Record<string, readonly unknown[]>>;
}

export const FIXTURES: readonly Fixture[] = [v1];

/** その版までの移行だけで DB を作り、フィクスチャを入れて閉じる（前の版のデータを再現する）。 */
export async function seedFixture(
  name: string,
  fixture: Fixture,
  migrations: readonly Migration[] = MIGRATIONS,
) {
  const db = new VillageLogDb(
    name,
    migrations.filter((m) => m.version <= fixture.version),
  );
  await db.open();
  await db.transaction('rw', Object.keys(fixture.stores), async () => {
    for (const [store, rows] of Object.entries(fixture.stores)) await db.table(store).bulkAdd([...rows]);
  });
  db.close();
}
