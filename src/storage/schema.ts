import { Dexie, type Table, type Transaction } from 'dexie';
import type { ContentKind, Difficulty, PlayMode, TableShape } from '@domain/content';
import type {
  FactEntry,
  GameId,
  Gender,
  Knowledge,
  Personality,
  PlayerId,
  Regulation,
  Role,
} from '@domain/types';

/**
 * IndexedDB のスキーマ v1（STO-01。設計 9、GAP-13・GAP-15、DEC-05）。
 * 設計 9 のストアに、ソロの秘匿情報の暗号文（gameSecrets）とゲームごとの鍵（gameKeys）を加える。
 * 投票と関係は facts に、CPU の知識と夜の行動は暗号化して gameSecrets に置く（GAP-13）。
 */
export const DB_NAME = 'village-log';
export const SCHEMA_VERSION = 1;

/** 柱（ソロ・リアル支援）。 */
export type Pillar = 'solo' | 'real';
export type GameStatus = 'playing' | 'ended';

export interface GameRecord {
  readonly id: GameId;
  readonly pillar: Pillar;
  readonly mode: PlayMode;
  readonly regulation: Regulation;
  /** 自分の playerId（リアルの記録係は自分が席にいないことがある）。 */
  readonly you?: PlayerId;
  readonly tableShape?: TableShape;
  readonly difficulty?: Difficulty;
  /** 開始した時刻（エポックミリ秒）。 */
  readonly startedAt: number;
  readonly endedAt?: number;
  readonly status: GameStatus;
  readonly winner?: 'village' | 'wolf';
  /** 再現のための版（アプリ・推理エンジン・配信データ・witcore。STO-03）。 */
  readonly versions?: Readonly<Record<string, string>>;
}

export interface PlayerRecord {
  readonly gameId: GameId;
  readonly id: PlayerId;
  readonly name: string;
  readonly reading?: string;
  readonly seat?: number;
  readonly color?: string;
  readonly characterId?: string;
  readonly personality?: Personality;
  readonly gender?: Gender;
  /** 本当の役職。ソロの進行中は入れない（gameSecrets に暗号化して置き、終了時にここへ移す）。 */
  readonly role?: Role;
}

/** あなたの Knowledge（平文）。CPU の Knowledge はソロの進行中は gameSecrets に置く。 */
export interface KnowledgeRecord {
  readonly gameId: GameId;
  readonly holder: PlayerId;
  readonly knowledge: Knowledge;
}

export interface FactRecord extends FactEntry {
  /** 追加の順（自動増加）。 */
  readonly seq?: number;
  readonly gameId: GameId;
  readonly day: number;
}

export type SpeakerStatus = 'known' | 'unknown';

export interface UtteranceRecord {
  readonly id: string;
  readonly gameId: GameId;
  readonly day: number;
  readonly at: number;
  readonly speaker?: PlayerId;
  /** 話しかけた相手（ソロの CPU の発言。みんなに向けた発言ならなし）。 */
  readonly to?: PlayerId;
  readonly speakerStatus: SpeakerStatus;
  /** 文字起こしか入力した文（音声は保存しない）。 */
  readonly text?: string;
  /** CPU のセリフの ID。 */
  readonly lineId?: string;
  readonly category?: string;
  readonly confidence?: number;
}

export interface InferenceRecord {
  readonly gameId: GameId;
  readonly day: number;
  readonly seq: number;
  readonly at: number;
  /** 人狼度・真贋・矛盾のスナップショット（振り返り用）。 */
  readonly snapshot: unknown;
}

export interface ContentRecord {
  readonly kind: ContentKind;
  readonly version: string;
  readonly sha256: string;
  readonly data: unknown;
  /** 想定場面の埋め込み（モデルの版つき。STO-06）。 */
  readonly embeddings?: { readonly model: string; readonly vectors: readonly Float32Array[] };
}

export interface SoloStatsRecord {
  readonly role: Role;
  readonly difficulty: Difficulty;
  readonly games: number;
  readonly wins: number;
}

export interface SettingRecord {
  readonly key: string;
  readonly value: unknown;
}

/** 秘匿情報の種類（PLAN §3.3(1)）。 */
/** soloState: ソロの進行の状態まるごと（再読み込みから再開するため。UI-05）。 */
export type SecretKind = 'roles' | 'knowledge' | 'nightActions' | 'cpuViews' | 'seed' | 'soloState';

/** 暗号化した秘匿情報（進行中）か、終了後に開いた平文。 */
export type GameSecretRecord = SealedSecret | OpenedSecret;

export interface SealedSecret {
  readonly gameId: GameId;
  readonly kind: SecretKind;
  readonly iv: Uint8Array<ArrayBuffer>;
  readonly data: ArrayBuffer;
  readonly schemaVersion: number;
}

export interface OpenedSecret {
  readonly gameId: GameId;
  readonly kind: SecretKind;
  /** 終了後の平文（振り返りと書き出しのため）。 */
  readonly plain: unknown;
  readonly schemaVersion: number;
}

export interface GameKeyRecord {
  readonly gameId: GameId;
  /** 取り出し不可の AES-GCM 鍵（構造化複製でそのまま保存する）。 */
  readonly key: CryptoKey;
}

/** ストアと主キー・インデックス（Dexie の書き方）。 */
export const STORES_V1 = {
  games: 'id, pillar, startedAt, status',
  players: '[gameId+id], gameId',
  knowledge: '[gameId+holder], gameId',
  facts: '++seq, &[gameId+id], [gameId+day], gameId',
  utterances: 'id, [gameId+day], speakerStatus, gameId',
  inferences: '[gameId+day+seq], gameId',
  content: '[kind+version], kind',
  soloStats: '[role+difficulty]',
  settings: 'key',
  gameSecrets: '[gameId+kind], gameId',
  gameKeys: 'gameId',
} as const;

/**
 * スキーマの版ごとの定義と移行（STO-05。設計 9）。版を上げるときは末尾に足し、
 * src/storage/fixtures/ に前の版のフィクスチャを置いて、migrations.browser.test.ts で移行を確かめる。
 */
export interface Migration {
  readonly version: number;
  /** その版で変わるストアの定義（Dexie の書き方。null は削除）。 */
  readonly stores: Readonly<Record<string, string | null>>;
  /** 前の版のデータを書き換える（Dexie の upgrade）。 */
  readonly upgrade?: (tx: Transaction) => PromiseLike<unknown> | void;
}

export const MIGRATIONS: readonly Migration[] = [{ version: 1, stores: STORES_V1 }];

/** ゲームに紐づくストア（削除のときにまとめて消す）。 */
export const GAME_STORES = [
  'games',
  'players',
  'knowledge',
  'facts',
  'utterances',
  'inferences',
  'gameSecrets',
  'gameKeys',
] as const;

export class VillageLogDb extends Dexie {
  games!: Table<GameRecord, GameId>;
  players!: Table<PlayerRecord, [GameId, PlayerId]>;
  knowledge!: Table<KnowledgeRecord, [GameId, PlayerId]>;
  facts!: Table<FactRecord, number>;
  utterances!: Table<UtteranceRecord, string>;
  inferences!: Table<InferenceRecord, [GameId, number, number]>;
  content!: Table<ContentRecord, [ContentKind, string]>;
  soloStats!: Table<SoloStatsRecord, [Role, Difficulty]>;
  settings!: Table<SettingRecord, string>;
  gameSecrets!: Table<GameSecretRecord, [GameId, SecretKind]>;
  gameKeys!: Table<GameKeyRecord, GameId>;

  constructor(name: string = DB_NAME, migrations: readonly Migration[] = MIGRATIONS) {
    super(name);
    for (const m of migrations) {
      const v = this.version(m.version).stores(m.stores);
      if (m.upgrade) v.upgrade(m.upgrade);
    }
  }
}

/** DB を開く（テストでは名前を変えて使う）。 */
export async function openDb(name: string = DB_NAME): Promise<VillageLogDb> {
  const db = new VillageLogDb(name);
  await db.open();
  return db;
}

// ---- ストアごとの型つきの読み書き ----

export const saveGame = (db: VillageLogDb, game: GameRecord) => db.games.put(game);
export const loadGame = (db: VillageLogDb, id: GameId) => db.games.get(id);
export const playersOf = (db: VillageLogDb, gameId: GameId) =>
  db.players.where('gameId').equals(gameId).toArray();

/** 事実は追加だけ（設計 9）。追加の順で返す。 */
export const appendFacts = (db: VillageLogDb, facts: readonly FactRecord[]) => db.facts.bulkAdd([...facts]);
export const factsOf = (db: VillageLogDb, gameId: GameId) =>
  db.facts.where('gameId').equals(gameId).sortBy('seq');
export const factsOn = (db: VillageLogDb, gameId: GameId, day: number) =>
  db.facts.where('[gameId+day]').equals([gameId, day]).sortBy('seq');

export const utterancesOn = (db: VillageLogDb, gameId: GameId, day: number) =>
  db.utterances.where('[gameId+day]').equals([gameId, day]).sortBy('at');

export async function getSetting<T>(db: VillageLogDb, key: string, fallback: T): Promise<T> {
  const r = await db.settings.get(key);
  return r === undefined ? fallback : (r.value as T);
}
export const putSetting = (db: VillageLogDb, key: string, value: unknown) => db.settings.put({ key, value });

/** ソロの戦績に1戦を足す。 */
export async function recordSoloResult(db: VillageLogDb, role: Role, difficulty: Difficulty, won: boolean) {
  await db.transaction('rw', db.soloStats, async () => {
    const r = await db.soloStats.get([role, difficulty]);
    await db.soloStats.put({
      role,
      difficulty,
      games: (r?.games ?? 0) + 1,
      wins: (r?.wins ?? 0) + (won ? 1 : 0),
    });
  });
}

/** ゲームに紐づく全ストアと、そのゲームの設定（キーが `…:<id>`）から、そのゲームを消す。 */
export async function deleteGame(db: VillageLogDb, gameId: GameId): Promise<void> {
  await db.transaction('rw', [...GAME_STORES, 'settings'], async () => {
    await db.settings.filter((s) => s.key.endsWith(`:${gameId}`)).delete();
    await db.games.delete(gameId);
    await db.gameKeys.delete(gameId);
    for (const store of ['players', 'knowledge', 'facts', 'utterances', 'inferences', 'gameSecrets'] as const)
      await db.table(store).where('gameId').equals(gameId).delete();
  });
}
