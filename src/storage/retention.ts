import type { GameId } from '@domain/types';
import { deleteGame, getSetting, putSetting, type VillageLogDb } from './schema';

/**
 * 保存期間と永続化（STO-04。設計 9、仕様 3.3・10）。
 */
export const RETENTION_DAYS_DEFAULT = 90;
export const SETTING_RETENTION_DAYS = 'retentionDays';
/** 永続化が通らなかったので、書き出し（JSON）を勧める印。 */
export const SETTING_SUGGEST_EXPORT = 'suggestExport';
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 終了から保存期間を過ぎたゲームを、関連する全ストアから消す（起動時と、設定で期間を変えたときに呼ぶ）。
 * 終わっていないゲームと、ゲームに紐づかない戦績・設定は消さない。消したゲームの ID を返す。
 */
export async function purgeExpired(db: VillageLogDb, now: number): Promise<GameId[]> {
  const days = await getSetting(db, SETTING_RETENTION_DAYS, RETENTION_DAYS_DEFAULT);
  const limit = now - days * DAY_MS;
  const expired = await db.games
    .where('status')
    .equals('ended')
    .filter((g) => (g.endedAt ?? g.startedAt) < limit)
    .primaryKeys();
  for (const id of expired) await deleteGame(db, id);
  return expired;
}

/** navigator.storage のうち使う部分（テストで差し替える）。 */
export interface PersistentStorage {
  persisted(): Promise<boolean>;
  persist(): Promise<boolean>;
}

/**
 * 永続化を求める。通らなければ書き出しを勧める印を立てる（通れば下ろす）。
 * 結果（永続化されているか）を返す。
 */
export async function ensurePersistence(
  db: VillageLogDb,
  storage: PersistentStorage | null = globalThis.navigator?.storage ?? null,
): Promise<boolean> {
  let ok: boolean;
  try {
    ok = storage ? (await storage.persisted()) || (await storage.persist()) : false;
  } catch {
    ok = false;
  }
  await putSetting(db, SETTING_SUGGEST_EXPORT, !ok);
  return ok;
}

/** Safari（iPhone・iPad・Mac）で、ホーム画面に追加していないとき。 */
export function needsSafariNotice(userAgent: string, standalone: boolean): boolean {
  const safari =
    /Safari\//.test(userAgent) && !/Chrome\/|Chromium\/|CriOS\/|FxiOS\/|EdgiOS\/|Edg\//.test(userAgent);
  return safari && !standalone;
}

/** Safari の案内文（画面の文言の正本は UI-xx で配信データに移す）。 */
export const SAFARI_NOTICE =
  'Safari では、ホーム画面に追加していないと、7日間使わないあいだに記録が消えることがあります。ホーム画面に追加するか、ときどき記録を書き出してください。';
