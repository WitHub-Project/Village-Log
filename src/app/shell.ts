import { continuable, pastGames } from '@storage/games';
import { purgeExpired } from '@storage/retention';
import { openDb, type GameRecord, type VillageLogDb } from '@storage/schema';

/**
 * アプリの枠が使う公開関数（UI-02）。画面は storage を直接読まず、ここを通す。
 */
let dbPromise: Promise<VillageLogDb> | undefined;

/** アプリのデータベース（1つだけ開く）。開いたときに、保存期間を過ぎた対局を消す（設計 9）。 */
export function appDb(): Promise<VillageLogDb> {
  dbPromise ??= openDb().then(async (db) => {
    // 画面が読む前に消す。消せなくてもアプリは使え、次に開いたときにまた消す
    await purgeExpired(db, Date.now()).catch(() => undefined);
    return db;
  });
  return dbPromise;
}

export interface HomeGame {
  readonly id: string;
  readonly pillar: GameRecord['pillar'];
  readonly startedAt: number;
  /** 構成の名前（9人村など）。 */
  readonly regulation: string;
  readonly winner?: GameRecord['winner'];
}

export interface HomeState {
  /** 「続きから」（進行中のいちばん新しいゲーム）。 */
  readonly continuable?: HomeGame;
  /** 過去の対局（新しい順に PAST_ON_HOME 局まで）。 */
  readonly past: readonly HomeGame[];
  /** それより古い対局の数（「過去ログ」で見る）。 */
  readonly older: number;
}

/** ホームの「過去の対局」に出す数。これより古い対局は「過去ログ」に出す（UX-29）。 */
export const PAST_ON_HOME = 5;

const toHome = (g: GameRecord): HomeGame => ({
  id: g.id,
  pillar: g.pillar,
  startedAt: g.startedAt,
  regulation: g.regulation.name,
  ...(g.winner ? { winner: g.winner } : {}),
});

export async function homeState(db?: VillageLogDb): Promise<HomeState> {
  const d = db ?? (await appDb());
  const [c, ended] = await Promise.all([continuable(d), pastGames(d)]);
  return {
    ...(c ? { continuable: toHome(c) } : {}),
    past: ended.slice(0, PAST_ON_HOME).map(toHome),
    older: Math.max(0, ended.length - PAST_ON_HOME),
  };
}

/** 過去ログ（ホームに出さない、古い対局。新しい順）。 */
export async function olderGames(db?: VillageLogDb): Promise<HomeGame[]> {
  return (await pastGames(db ?? (await appDb()))).slice(PAST_ON_HOME).map(toHome);
}

/** ゲームの画面への道（ソロとリアルで違う）。 */
export const gamePath = (g: Pick<HomeGame, 'id' | 'pillar'>) => `/${g.pillar}/${encodeURIComponent(g.id)}`;
