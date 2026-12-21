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
  /** 音声入力を使うか（リアル支援。REAL-06）。 */
  readonly voice: boolean;
  /** 自動で決めた音声認識の方式（まだ調べていなければ undefined）。 */
  readonly speechMode?: 'native-local' | 'whisper';
}

/** 音声入力のオン・オフと、自動で決めた音声認識の方式（app/real/play が書く）。 */
export const VOICE_KEY = 'voiceInput';
export const SPEECH_MODE_KEY = 'speechMode';
/** 最低輝度モード（プレイ画面の通知以外を更に暗く。UX-04）。 */
export const DIM_KEY = 'dimMode';
export const SPEECH_MODE_LABELS = {
  'native-local': '端末内の音声認識',
  whisper: '小型 Whisper（端末内）',
} as const;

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
    voice: await getSetting<boolean>(d, VOICE_KEY, true),
    ...(await speechModeOf(d)),
  };
}

async function speechModeOf(d: VillageLogDb): Promise<{ speechMode?: 'native-local' | 'whisper' }> {
  const m = await getSetting<'native-local' | 'whisper' | undefined>(d, SPEECH_MODE_KEY, undefined);
  return m ? { speechMode: m } : {};
}

export async function saveVoice(on: boolean, db?: VillageLogDb): Promise<void> {
  await putSetting(db ?? (await appDb()), VOICE_KEY, on);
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
