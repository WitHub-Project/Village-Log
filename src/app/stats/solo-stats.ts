import { DIFFICULTIES, type Difficulty } from '@domain/content';
import { ROLES, type Role } from '@domain/types';
import { recordSoloResult, type VillageLogDb } from '@storage/schema';

/** ソロの戦績（APP-04。F-21）。役職×難易度の対戦数と勝ち数。 */
export interface SoloStatsRow {
  readonly role: Role;
  readonly difficulty: Difficulty;
  readonly games: number;
  readonly wins: number;
  /** 勝率（対戦がなければ undefined）。 */
  readonly winRate?: number;
}

export const recordSoloGame = (db: VillageLogDb, r: { role: Role; difficulty: Difficulty; won: boolean }) =>
  recordSoloResult(db, r.role, r.difficulty, r.won);

/** 全部の役職×難易度（対戦がなくても 0 で並べる）。 */
export async function soloStatsTable(db: VillageLogDb): Promise<SoloStatsRow[]> {
  const saved = await db.soloStats.toArray();
  return ROLES.flatMap((role) =>
    DIFFICULTIES.map((difficulty): SoloStatsRow => {
      const r = saved.find((x) => x.role === role && x.difficulty === difficulty);
      const games = r?.games ?? 0;
      const wins = r?.wins ?? 0;
      return { role, difficulty, games, wins, ...(games > 0 ? { winRate: wins / games } : {}) };
    }),
  );
}

/** 合計（全体・役職ごと・難易度ごと）。 */
export function totals(rows: readonly SoloStatsRow[]) {
  const sum = (xs: readonly SoloStatsRow[]) => {
    const games = xs.reduce((n, r) => n + r.games, 0);
    const wins = xs.reduce((n, r) => n + r.wins, 0);
    return { games, wins, ...(games > 0 ? { winRate: wins / games } : {}) };
  };
  return {
    all: sum(rows),
    byRole: Object.fromEntries(ROLES.map((role) => [role, sum(rows.filter((r) => r.role === role))])),
    byDifficulty: Object.fromEntries(
      DIFFICULTIES.map((d) => [d, sum(rows.filter((r) => r.difficulty === d))]),
    ),
  };
}
