import { afterEach, describe, expect, it } from 'vitest';
import { gameId, type Regulation } from '@domain/types';
import { finishGame, startGame } from './games';
import {
  ensurePersistence,
  needsSafariNotice,
  purgeExpired,
  RETENTION_DAYS_DEFAULT,
  SETTING_RETENTION_DAYS,
  SETTING_SUGGEST_EXPORT,
} from './retention';
import { getSetting, loadGame, openDb, putSetting, recordSoloResult, type VillageLogDb } from './schema';

const opened: VillageLogDb[] = [];
async function freshDb() {
  const db = await openDb(`retention-${crypto.randomUUID()}`);
  opened.push(db);
  return db;
}
afterEach(async () => {
  for (const db of opened.splice(0)) {
    db.close();
    await db.delete();
  }
});

const DAY = 24 * 60 * 60 * 1000;
const regulation = { id: 'v5', name: '5人村' } as Regulation;
const versions = { app: '0', engine: '1', content: 'x', aiCore: 'y' };
async function game(db: VillageLogDb, id: string, endedDaysAgo: number | undefined, now: number) {
  await startGame(
    db,
    { id: gameId(id), pillar: 'real', mode: 'assist', regulation, startedAt: now - 200 * DAY },
    [],
    versions,
  );
  await db.facts.add({
    id: 'f1' as never,
    gameId: gameId(id),
    day: 1,
    at: 0,
    status: 'confirmed',
    fact: { kind: 'phase', day: 1, phase: 'day' },
  });
  if (endedDaysAgo !== undefined) await finishGame(db, gameId(id), { endedAt: now - endedDaysAgo * DAY });
}

describe('保存期間と永続化（STO-04）', () => {
  it('終了から保存期間（初期値90日）を過ぎたゲームだけを全ストアから消す', async () => {
    const db = await freshDb();
    const now = 1_000 * DAY;
    await game(db, 'old', 91, now);
    await game(db, 'recent', 89, now);
    await game(db, 'playing', undefined, now);
    expect(RETENTION_DAYS_DEFAULT).toBe(90);
    expect(await purgeExpired(db, now)).toEqual(['old']);
    expect(await loadGame(db, gameId('old'))).toBeUndefined();
    expect(await db.facts.where('gameId').equals('old').count()).toBe(0);
    expect(await loadGame(db, gameId('recent'))).toBeDefined();
    expect(await loadGame(db, gameId('playing'))).toBeDefined();
    // 保存期間を短くすると、次の起動で消える
    await putSetting(db, SETTING_RETENTION_DAYS, 30);
    expect(await purgeExpired(db, now)).toEqual(['recent']);
  });

  it('ちょうど期間のゲームは残し、戦績とほかの設定には触らない', async () => {
    const db = await freshDb();
    const now = 1_000 * DAY;
    await game(db, 'just', 90, now);
    await game(db, 'over', 90 + 1 / DAY, now);
    await recordSoloResult(db, 'seer', 'normal', true);
    await putSetting(db, 'boardMemo:over', 'メモ');
    await putSetting(db, 'boardMemo:just', 'メモ');
    await putSetting(db, 'userLevel', 'intermediate');
    expect(await purgeExpired(db, now)).toEqual(['over']);
    expect(await db.soloStats.toArray()).toEqual([{ role: 'seer', difficulty: 'normal', games: 1, wins: 1 }]);
    expect(await db.settings.toCollection().primaryKeys()).toEqual(['boardMemo:just', 'userLevel']);
  });

  it('永続化が通らなければ書き出しを勧める印を立て、通れば下ろす', async () => {
    const db = await freshDb();
    expect(
      await ensurePersistence(db, {
        persisted: () => Promise.resolve(false),
        persist: () => Promise.resolve(false),
      }),
    ).toBe(false);
    expect(await getSetting(db, SETTING_SUGGEST_EXPORT, false)).toBe(true);
    expect(
      await ensurePersistence(db, {
        persisted: () => Promise.resolve(false),
        persist: () => Promise.resolve(true),
      }),
    ).toBe(true);
    expect(await getSetting(db, SETTING_SUGGEST_EXPORT, true)).toBe(false);
    expect(
      await ensurePersistence(db, {
        persisted: () => Promise.resolve(true),
        persist: () => Promise.reject(new Error('呼ばない')),
      }),
    ).toBe(true);
    expect(
      await ensurePersistence(db, {
        persisted: () => Promise.reject(new Error('x')),
        persist: () => Promise.resolve(true),
      }),
    ).toBe(false);
    expect(await ensurePersistence(db, null)).toBe(false);
    // 実ブラウザの navigator.storage は persist() で許可を求めることがあるので、persisted() だけ確かめる
    expect(typeof (await navigator.storage.persisted())).toBe('boolean');
  });

  it('Safari でホーム画面に追加していないときだけ案内を出す', () => {
    const safari =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
    const chromeIos =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1';
    const chrome =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
    expect(needsSafariNotice(safari, false)).toBe(true);
    expect(needsSafariNotice(safari, true)).toBe(false);
    expect(needsSafariNotice(chromeIos, false)).toBe(false);
    expect(needsSafariNotice(chrome, false)).toBe(false);
  });
});
