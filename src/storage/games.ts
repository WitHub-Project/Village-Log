import type { FactEntry, FactStatus, GameId } from '@domain/types';
import {
  appendFacts,
  factsOf,
  playersOf,
  type FactRecord,
  type GameRecord,
  type PlayerRecord,
  type VillageLogDb,
} from './schema';

/**
 * ゲームの保存・再開と版の記録（STO-03。設計 9・10）。
 * 事実は追加だけ。確認待ちの確定・却下だけは、その事実の status を書き換える（中身は変えない）。
 * 盤面は保存せず、起動時に事実から作り直す（domain の buildBoard。app が呼ぶ）。
 */

/** 再現のための版（ゲームごとに記録する）。 */
export interface GameVersions {
  /** アプリ（package.json の version）。 */
  readonly app: string;
  /** 推理エンジンと GM（ENGINE_VERSION）。 */
  readonly engine: string;
  /** 配信データ（manifest の中身のハッシュ）。 */
  readonly content: string;
  /** 共通ライブラリ witcore（とモデル）の版。保存した記録と互換を保つため、項目名は旧名の aiCore のまま。 */
  readonly aiCore: string;
}

export type NewGame = Omit<GameRecord, 'status' | 'versions' | 'endedAt' | 'winner'>;

export async function startGame(
  db: VillageLogDb,
  game: NewGame,
  players: readonly Omit<PlayerRecord, 'gameId'>[],
  versions: GameVersions,
): Promise<void> {
  await db.transaction('rw', db.games, db.players, async () => {
    await db.games.add({ ...game, status: 'playing', versions: { ...versions } });
    await db.players.bulkAdd(players.map((p) => ({ ...p, gameId: game.id })));
  });
}

const dayOf = (e: FactEntry): number => ('day' in e.fact ? e.fact.day : 0);

/** 事実を足す（追加だけ）。 */
export async function recordFacts(
  db: VillageLogDb,
  gameId: GameId,
  entries: readonly FactEntry[],
): Promise<void> {
  await appendFacts(
    db,
    entries.map((e) => ({ ...e, gameId, day: dayOf(e) })),
  );
}

/** 確認待ちの事実を確定・却下する。 */
export async function setFactStatus(
  db: VillageLogDb,
  gameId: GameId,
  id: FactEntry['id'],
  status: FactStatus,
) {
  const n = await db.facts.where('[gameId+id]').equals([gameId, id]).modify({ status });
  if (n === 0) throw new Error(`事実がない: ${gameId}/${id}`);
}

const toEntry = ({ seq: _seq, gameId: _g, day: _d, ...entry }: FactRecord): FactEntry => entry;

export interface SavedGame {
  readonly game: GameRecord;
  readonly players: readonly PlayerRecord[];
  /** 事実のログ（追加の順）。 */
  readonly log: readonly FactEntry[];
}

/** 保存したゲームを読む（再開・振り返り）。 */
export async function loadSavedGame(db: VillageLogDb, id: GameId): Promise<SavedGame | undefined> {
  return db.transaction('r', db.games, db.players, db.facts, async () => {
    const game = await db.games.get(id);
    if (!game) return undefined;
    const [players, facts] = await Promise.all([playersOf(db, id), factsOf(db, id)]);
    return { game, players, log: facts.map(toEntry) };
  });
}

/** 「続きから」: 進行中のゲームのうち、いちばん新しく始めたもの。 */
export async function continuable(db: VillageLogDb): Promise<GameRecord | undefined> {
  const playing = await db.games.where('status').equals('playing').toArray();
  return playing.sort((a, b) => b.startedAt - a.startedAt)[0];
}

/** 終わったゲーム（新しい順）。 */
export async function pastGames(db: VillageLogDb, limit = 50): Promise<GameRecord[]> {
  return db.games
    .orderBy('startedAt')
    .reverse()
    .filter((g) => g.status === 'ended')
    .limit(limit)
    .toArray();
}

export async function finishGame(
  db: VillageLogDb,
  id: GameId,
  result: { readonly endedAt: number; readonly winner?: 'village' | 'wolf' },
): Promise<void> {
  const n = await db.games.update(id, {
    status: 'ended',
    endedAt: result.endedAt,
    ...(result.winner ? { winner: result.winner } : {}),
  });
  if (n === 0) throw new Error(`ゲームがない: ${id}`);
}
