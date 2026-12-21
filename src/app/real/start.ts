import { ENGINE_VERSION } from '@domain/gm/engine';
import type { GameId, Knowledge } from '@domain/types';
import { startGame } from '@storage/games';
import { getSetting, putSetting, type VillageLogDb } from '@storage/schema';
import { appContent, contentOf } from '../content/store';
import { APP_VERSION, WITCORE_VERSION } from '../settings';
import { appDb } from '../shell';
import {
  prepareRealGame,
  realOptions,
  resizeSeats,
  type RealChoice,
  type RealOptions,
  type RealPrepareResult,
} from './setup';

/**
 * リアルの村を始める（REAL-03）。前回の設定（座席を含む）を覚えて次のゲームに引き継ぐ。
 * あなたの役職と私的情報はゲームごとの設定に置く（画面では★だけ）。
 */
const LAST_KEY = 'realLastChoice';

export interface RealSetupData {
  readonly options: RealOptions;
  readonly initial: RealChoice;
}

export async function loadRealSetup(): Promise<RealSetupData> {
  const options = realOptions(contentOf(await appContent(), 'regulations'));
  const last = await getSetting<RealChoice | undefined>(await appDb(), LAST_KEY, undefined);
  const valid =
    last && (last.regulationId === 'manual' || options.presets.some((p) => p.id === last.regulationId));
  if (!valid) return { options, initial: options.defaults };
  // 座席は引き継ぐ。役職と仲間はゲームごとに選び直す
  const { yourRole: _r, mates: _m, ...rest } = last;
  return {
    options,
    initial: { ...options.defaults, ...rest, seats: resizeSeats(last.seats, last.seats.length) },
  };
}

export async function startRealSetup(
  choice: RealChoice,
  options: RealOptions,
): Promise<RealPrepareResult & { id?: string }> {
  const r = prepareRealGame(choice, options);
  if (!r.ok) return r;
  const db = await appDb();
  const boot = await appContent();
  const id = crypto.randomUUID() as GameId;
  await startGame(
    db,
    {
      id,
      pillar: 'real',
      mode: r.game.mode,
      regulation: r.game.regulation,
      ...(r.game.you ? { you: r.game.you } : {}),
      tableShape: r.game.tableShape,
      startedAt: Date.now(),
    },
    r.game.players.map((p) => ({ ...p })),
    {
      app: APP_VERSION,
      engine: String(ENGINE_VERSION),
      content: JSON.stringify(boot.versions),
      aiCore: WITCORE_VERSION,
    },
  );
  if (r.game.you) await db.knowledge.put({ gameId: id, holder: r.game.you, knowledge: r.game.knowledge });
  // 次のゲームに引き継ぐのは座席と形とルールだけ（役職と仲間は残さない）
  const { yourRole: _r, mates: _m, ...keep } = choice;
  await putSetting(db, LAST_KEY, keep);
  return { ...r, id };
}

/** リアルの村のあなたの知識（knowledge ストア。記録係なら undefined）。 */
export async function realKnowledge(id: string, db?: VillageLogDb): Promise<Knowledge | undefined> {
  const d = db ?? (await appDb());
  return (await d.knowledge.where('gameId').equals(id).first())?.knowledge;
}
