import type { SpeechInitResult } from '@domain/ports/witcore';
import { getSetting, putSetting, type VillageLogDb } from '@storage/schema';
import { purgeExpired, RETENTION_DAYS_DEFAULT, SETTING_RETENTION_DAYS } from '@storage/retention';
import { appDb } from './shell';
import { clearAnalyticsIds } from './shared/analytics';
import { CONTENT_VERSIONS_KEY, type ContentVersions } from './content/boot';
import { MODEL_CACHE, VOICE_CACHE } from '@workers/model-cache';

/** 設定（UI-10。仕様 8）。画面は storage を直接読まず、ここを通す。 */
export type SpeechMode = SpeechInitResult['mode'];
export type UserLevel = 'beginner' | 'intermediate';
export const LEVEL_KEY = 'userLevel';
/** 保存期間の選択肢（日）。 */
export const RETENTION_CHOICES = [30, 90, 180, 365] as const;

export interface AppSettings {
  readonly level: UserLevel;
  readonly retentionDays: number;
  /** 音声入力を使うか（リアル支援とソロ。REAL-06・UX-02）。 */
  readonly voice: boolean;
  /** 電池の軽量モード（UX-06）。 */
  readonly light: boolean;
  /** 自動で決めた音声認識の方式（まだ調べていなければ undefined）。 */
  readonly speechMode?: SpeechMode;
}

/** 音声入力のオン・オフと、自動で決めた音声認識の方式（app/real/play が書く）。 */
export const VOICE_KEY = 'voiceInput';
export const SPEECH_MODE_KEY = 'speechMode';
/** 最後に読み込んだ音声認識のモデルの版（REAL-11）。 */
export const SPEECH_MODEL_KEY = 'speechModel';
/** 最低輝度モード（プレイ画面の通知以外を更に暗く。UX-04）。 */
export const DIM_KEY = 'dimMode';
/** 電池の軽量モード（手入力だけ。音声認識を読み込まない。UX-06）。 */
export const LIGHT_KEY = 'lightMode';
/** 電池が少ないと勧める（残り20%以下で充電していない）。 */
export const LOW_BATTERY = 0.2;
export const SPEECH_MODE_LABELS = {
  'native-local': '端末内の音声認識',
  whisper: '小型 Whisper（端末内）',
  // 2026年12月まで使っていた方式（前に覚えた設定の表示のため）
  reazonspeech: 'ReazonSpeech（端末内）',
  'chibi-asr-v2': 'chibi-asr-v2（端末内）',
} as const satisfies Record<SpeechMode, string>;

export interface VersionsInfo {
  readonly app: string;
  readonly content: ContentVersions;
  readonly aiCore: string;
  readonly model: string;
}

/** アプリの版（ビルドのときに package.json から入れる）。 */
export const APP_VERSION: string = (import.meta.env['VITE_APP_VERSION'] as string | undefined) ?? '0.0.0';
/** 共通ライブラリ witcore の版（ビルドのときに入っているパッケージから入れる）。 */
export const WITCORE_VERSION: string =
  (import.meta.env['VITE_WITCORE_VERSION'] as string | undefined) ?? '0.0.0';

export async function loadSettings(db?: VillageLogDb): Promise<AppSettings> {
  const d = db ?? (await appDb());
  return {
    level: await getSetting<UserLevel>(d, LEVEL_KEY, 'beginner'),
    retentionDays: await getSetting<number>(d, SETTING_RETENTION_DAYS, RETENTION_DAYS_DEFAULT),
    voice: await getSetting<boolean>(d, VOICE_KEY, true),
    light: await getSetting<boolean>(d, LIGHT_KEY, false),
    ...(await speechModeOf(d)),
  };
}

async function speechModeOf(d: VillageLogDb): Promise<{ speechMode?: SpeechMode }> {
  const m = await getSetting<SpeechMode | undefined>(d, SPEECH_MODE_KEY, undefined);
  return m ? { speechMode: m } : {};
}

export async function saveLight(on: boolean, db?: VillageLogDb): Promise<void> {
  await putSetting(db ?? (await appDb()), LIGHT_KEY, on);
}

/**
 * 電池が少ないか（Battery Status API。分からない端末では false）。少なければ軽量モードを勧める。
 */
export async function lowBattery(
  nav: { getBattery?: () => Promise<{ level: number; charging: boolean }> } = typeof navigator !== 'undefined'
    ? (navigator as unknown as { getBattery?: () => Promise<{ level: number; charging: boolean }> })
    : {},
): Promise<boolean> {
  if (!nav.getBattery) return false;
  try {
    const b = await nav.getBattery();
    return !b.charging && b.level <= LOW_BATTERY;
  } catch {
    return false;
  }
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
    aiCore: WITCORE_VERSION,
    // 埋め込みのモデルはまだつないでいない（NLU-06）
    model: await getSetting<string>(d, SPEECH_MODEL_KEY, '未読み込み'),
  };
}

/** 音声認識のモデルが端末にあるか。 */
export async function modelsStored(): Promise<boolean> {
  return typeof caches !== 'undefined' && (await caches.has(MODEL_CACHE));
}

/** 音声認識のモデルを消す（次に音声入力を始めるときに取り直す）。 */
export async function deleteModels(db?: VillageLogDb): Promise<void> {
  if (typeof caches !== 'undefined') await caches.delete(MODEL_CACHE);
  await (db ?? (await appDb())).settings.delete(SPEECH_MODEL_KEY);
}

/** すべてのデータを消す（対局・設定・配信データのキャッシュ・モデル・アクセス解析の番号）。元に戻せない。 */
export async function deleteAllData(db?: VillageLogDb): Promise<void> {
  const d = db ?? (await appDb());
  await d.transaction('rw', d.tables, async () => {
    for (const t of d.tables) await t.clear();
  });
  await deleteModels(d);
  if (typeof caches !== 'undefined') await caches.delete(VOICE_CACHE);
  clearAnalyticsIds();
}
