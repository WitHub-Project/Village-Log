import { getSetting, putSetting, type VillageLogDb } from '@storage/schema';
import { purgeExpired, RETENTION_DAYS_DEFAULT, SETTING_RETENTION_DAYS } from '@storage/retention';
import { appDb } from './shell';
import { CONTENT_VERSIONS_KEY, type ContentVersions } from './content/boot';

/** 設定（UI-10。仕様 8）。画面は storage を直接読まず、ここを通す。 */
export type UserLevel = 'beginner' | 'intermediate';
export const LEVEL_KEY = 'userLevel';
/** 保存期間の選択肢（日）。 */
export const RETENTION_CHOICES = [30, 90, 180, 365] as const;

export interface AppSettings {
  readonly level: UserLevel;
  readonly retentionDays: number;
}

export interface VersionsInfo {
  readonly app: string;
  readonly content: ContentVersions;
  readonly aiCore: string;
  readonly model: string;
}

/** アプリの版（ビルドのときに package.json から入れる）。 */
export const APP_VERSION: string = (import.meta.env['VITE_APP_VERSION'] as string | undefined) ?? '0.0.0';

export async function loadSettings(db?: VillageLogDb): Promise<AppSettings> {
  const d = db ?? (await appDb());
  return {
    level: await getSetting<UserLevel>(d, LEVEL_KEY, 'beginner'),
    retentionDays: await getSetting<number>(d, SETTING_RETENTION_DAYS, RETENTION_DAYS_DEFAULT),
  };
}

export async function saveLevel(level: UserLevel, db?: VillageLogDb): Promise<void> {
  await putSetting(db ?? (await appDb()), LEVEL_KEY, level);
}

/** 保存期間を変えたら、すぐに古いものを消す。 */
export async function saveRetention(days: number, now: number, db?: VillageLogDb): Promise<number> {
  // 消したゲームの数を返す
  const d = db ?? (await appDb());
  await putSetting(d, SETTING_RETENTION_DAYS, days);
  return (await purgeExpired(d, now)).length;
}

export async function versionsInfo(db?: VillageLogDb): Promise<VersionsInfo> {
  const d = db ?? (await appDb());
  return {
    app: APP_VERSION,
    content: await getSetting<ContentVersions>(d, CONTENT_VERSIONS_KEY, {}),
    // ai-core はまだつないでいない（EXT-01）。つないだら本物の版とモデルの版を入れる
    aiCore: 'フェイク（未接続）',
    model: '未読み込み',
  };
}

/** すべてのデータを消す（対局・設定・配信データのキャッシュ）。元に戻せない。 */
export async function deleteAllData(db?: VillageLogDb): Promise<void> {
  const d = db ?? (await appDb());
  await d.transaction('rw', d.tables, async () => {
    for (const t of d.tables) await t.clear();
  });
}
