import { afterEach, describe, expect, it } from 'vitest';
import { buildBoard } from '@domain/board/board';
import { append, confirm, retract, type FactLog } from '@domain/board/log';
import { gameId, playerId, type Fact, type Regulation } from '@domain/types';
import {
  continuable,
  finishGame,
  loadSavedGame,
  pastGames,
  recordFacts,
  setFactStatus,
  startGame,
  type GameVersions,
} from './games';
import { openDb, type VillageLogDb } from './schema';

const opened: VillageLogDb[] = [];
async function freshDb() {
  const db = await openDb(`games-${crypto.randomUUID()}`);
  opened.push(db);
  return db;
}
afterEach(async () => {
  for (const db of opened.splice(0)) {
    db.close();
    await db.delete();
  }
});

const [A, B, C, D, E] = ['A', 'B', 'C', 'D', 'E'].map(playerId);
const players = [A!, B!, C!, D!, E!];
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
const versions: GameVersions = { app: '0.1.0', engine: '1', content: 'abc123', aiCore: 'fake-ngram-1' };
const newGame = (id: string, startedAt: number) =>
  ({
    id: gameId(id),
    pillar: 'solo',
    mode: 'battle',
    regulation,
    you: A!,
    difficulty: 'normal',
    startedAt,
  }) as const;

describe('ゲームの保存・再開と版の記録（STO-03）', () => {
  it('事実を保存し、開き直した DB から同じ盤面を作り直す（取り消し・確定も含む）', async () => {
    const db = await freshDb();
    const G = gameId('g1');
    await startGame(
      db,
      newGame('g1', 100),
      players.map((id, i) => ({ id, name: `P${i}`, seat: i })),
      versions,
    );

    const facts: Fact[] = [
      { kind: 'phase', day: 1, phase: 'day' },
      { kind: 'co', day: 1, by: A!, role: 'seer' },
      { kind: 'divine', day: 1, by: A!, target: B!, result: 'black' },
      { kind: 'co', day: 1, by: C!, role: 'seer' },
    ];
    let log: FactLog = [];
    for (const [i, f] of facts.entries()) {
      const r = append(log, f, {
        at: i,
        ...(i === 3 ? { status: 'pending' as const, confidence: 0.6 } : {}),
      });
      await recordFacts(db, G, [r.entry]);
      log = r.log;
    }
    const r = retract(log, log[2]!.id, 10);
    await recordFacts(db, G, [r.entry]);
    log = confirm(r.log, log[3]!.id);
    await setFactStatus(db, G, log[3]!.id, 'confirmed');

    db.close();
    await db.open();
    const saved = (await loadSavedGame(db, G))!;
    expect(saved.log).toEqual(log);
    expect(saved.players.map((p) => p.id)).toEqual(players);
    expect(buildBoard(players, saved.log)).toEqual(buildBoard(players, log));
    expect(buildBoard(players, saved.log).results).toHaveLength(0); // 取り消した占い結果は入らない
    expect(saved.game.versions).toEqual(versions);
    expect(saved.game.status).toBe('playing');
  });

  it('事実は追加だけ（同じゲームの同じ ID は入らない）。別のゲームの同じ ID は入る', async () => {
    const db = await freshDb();
    const entry = append([], { kind: 'phase', day: 1, phase: 'day' }, { at: 0 }).entry;
    await recordFacts(db, gameId('g1'), [entry]);
    await expect(recordFacts(db, gameId('g1'), [entry])).rejects.toThrow();
    await recordFacts(db, gameId('g2'), [entry]);
    expect(await db.facts.count()).toBe(2);
    await expect(setFactStatus(db, gameId('g1'), entry.id, 'rejected')).resolves.toBeUndefined();
    await expect(setFactStatus(db, gameId('g3'), entry.id, 'rejected')).rejects.toThrow('事実がない');
  });

  it('「続きから」は進行中でいちばん新しいゲーム。終わったゲームは新しい順に並ぶ', async () => {
    const db = await freshDb();
    expect(await continuable(db)).toBeUndefined();
    await startGame(db, newGame('old', 100), [], versions);
    await startGame(db, newGame('new', 300), [], versions);
    await startGame(db, newGame('mid', 200), [], versions);
    expect((await continuable(db))?.id).toBe('new');
    await finishGame(db, gameId('new'), { endedAt: 400, winner: 'village' });
    await finishGame(db, gameId('old'), { endedAt: 500 });
    expect((await continuable(db))?.id).toBe('mid');
    expect((await pastGames(db)).map((g) => g.id)).toEqual(['new', 'old']);
    expect((await loadSavedGame(db, gameId('new')))?.game).toMatchObject({
      status: 'ended',
      endedAt: 400,
      winner: 'village',
    });
    await expect(finishGame(db, gameId('none'), { endedAt: 1 })).rejects.toThrow('ゲームがない');
    expect(await loadSavedGame(db, gameId('none'))).toBeUndefined();
  });
});
