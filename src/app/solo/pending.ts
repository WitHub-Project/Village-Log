import { getSetting, putSetting } from '@storage/schema';
import { appContent, contentOf } from '../content/store';
import { appDb } from '../shell';
import {
  prepareSoloGame,
  soloOptions,
  type PendingSoloGame,
  type PrepareResult,
  type SoloChoice,
  type SoloOptions,
} from './setup';

/**
 * ソロの設定の読み書き（UI-04）。前回の選択を覚え、始めるゲームの設定を対戦の画面（UI-05）に渡す。
 */
const LAST_CHOICE_KEY = 'soloLastChoice';
/** ゲームごとの設定（始める前に置き、再開のときも読む）。 */
export const soloSetupKey = (id: string) => `soloSetup:${id}`;

export interface SoloSetupData {
  readonly options: SoloOptions;
  /** 前回の選択（なければ初期値）。 */
  readonly initial: SoloChoice;
}

export async function loadSoloSetup(): Promise<SoloSetupData> {
  const boot = await appContent();
  const options = soloOptions(contentOf(boot, 'regulations'), contentOf(boot, 'characters'));
  const last = await getSetting<SoloChoice | undefined>(await appDb(), LAST_CHOICE_KEY, undefined);
  const valid =
    last && (last.regulationId === 'manual' || options.presets.some((p) => p.id === last.regulationId));
  return { options, initial: valid ? { ...options.defaults, ...last } : options.defaults };
}

/** 確かめて保存し、ゲームの id を返す。 */
export async function startSoloSetup(choice: SoloChoice, options: SoloOptions): Promise<PrepareResult> {
  const db = await appDb();
  // 画面テストのビルド（--mode e2e）だけ、シードと表示間隔と自動で進めるかを決められる（UI-11）
  const e2e =
    import.meta.env.MODE === 'e2e'
      ? await getSetting<{ seed?: number; lineIntervalMs?: number; autoTalk?: boolean } | undefined>(
          db,
          'e2eSoloOverrides',
          undefined,
        )
      : undefined;
  const seed = e2e?.seed ?? crypto.getRandomValues(new Uint32Array(1))[0]!;
  const prepared = prepareSoloGame(choice, options, crypto.randomUUID(), seed);
  if (!prepared.ok) return prepared;
  const r = {
    ok: true as const,
    game: {
      ...prepared.game,
      ...(e2e?.lineIntervalMs !== undefined ? { lineIntervalMs: e2e.lineIntervalMs } : {}),
      ...(e2e?.autoTalk !== undefined ? { autoTalk: e2e.autoTalk } : {}),
    },
  };
  await putSetting(db, LAST_CHOICE_KEY, choice);
  await putSetting(db, soloSetupKey(r.game.id), r.game);
  return r;
}

/** 対戦の画面が、始めるゲームの設定を読む（UI-05）。 */
export async function pendingSoloGame(id: string): Promise<PendingSoloGame | undefined> {
  return getSetting<PendingSoloGame | undefined>(await appDb(), soloSetupKey(id), undefined);
}
