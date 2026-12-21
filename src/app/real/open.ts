import type { ScriptedUtterance } from '@domain/ports/fakes';
import type { FactLog } from '@domain/board/log';
import type { GameId, Knowledge, Regulation } from '@domain/types';
import { loadSavedGame } from '@storage/games';
import { createWorkerClient } from '@workers/client';
import type { BrainApi } from '@workers/brain.worker';
import { appContent, contentOf } from '../content/store';
import { appDb } from '../shell';
import { RealSession } from './session';
import { noSpeech, openSpeech, type SpeechInput } from './speech';
import { realKnowledge } from './start';

/**
 * リアルの村を開く（REAL-05）。speech と brain の Worker を立て、RealSession を返す。
 * 台本（script）は画面テストと確かめのページだけが渡す。
 */
export interface OpenedReal {
  readonly session: RealSession;
  readonly speech: SpeechInput;
  readonly players: readonly { readonly id: string; readonly name: string; readonly seat: number }[];
  readonly you?: string;
  readonly mode: 'assist' | 'recorder';
  readonly tableShape: 'round' | 'long' | 'ushape';
  readonly regulation: Regulation;
  readonly knowledge: Knowledge;
  /** brain の事実ログ（アドバイスの計算に使う）。 */
  log(): Promise<FactLog>;
  close(): void;
}

export async function openReal(
  id: string,
  opts: {
    readonly script?: readonly ScriptedUtterance[];
    readonly deviceMemory?: number;
    /** 電池の軽量モード（音声入力を読み込まない）。 */
    readonly light?: boolean;
  } = {},
): Promise<OpenedReal | undefined> {
  const db = await appDb();
  const saved = await loadSavedGame(db, id as GameId);
  if (!saved || saved.game.pillar !== 'real') return undefined;
  const boot = await appContent();
  const rules = contentOf(boot, 'rules');
  const players = [...saved.players].sort((a, b) => (a.seat ?? 0) - (b.seat ?? 0));
  const knowledge: Knowledge = (await realKnowledge(id, db)) ?? { privateResults: [] };
  const brain = createWorkerClient<BrainApi>(
    () => new Worker(new URL('../../workers/brain.worker.ts', import.meta.url), { type: 'module' }),
  );
  const speech = opts.light
    ? noSpeech()
    : openSpeech({
        players: players.map((p) => ({
          id: p.id,
          name: p.name,
          ...(p.reading ? { reading: p.reading } : {}),
        })),
        ...(opts.deviceMemory !== undefined ? { deviceMemory: opts.deviceMemory } : {}),
        ...(opts.script ? { script: opts.script } : {}),
      });
  const close = () => {
    speech.close();
    brain.terminate();
  };
  try {
    const ids = players.map((p) => p.id);
    await brain.api.init({
      players: ids,
      regulation: saved.game.regulation,
      knowledge,
      names: players.map((p) => ({ id: p.id, name: p.name, ...(p.reading ? { reading: p.reading } : {}) })),
      dictionary: contentOf(boot, 'dictionaries').entries,
      weights: {
        features: rules.features,
        hiddenRoleWeights: rules.hiddenRoleWeights,
        lineWeights: rules.lineWeights,
        displayStep: rules.displayStep,
      },
      contradictions: rules.contradictions,
      log: saved.log,
    });
    await brain.api.inferNow();
    const utterances = await db.utterances.where('gameId').equals(id).toArray();
    const session = new RealSession(
      {
        db,
        gameId: id as GameId,
        players: players.map((p) => ({ id: p.id, name: p.name })),
        regulation: saved.game.regulation,
        knowledge,
        speech,
        brain: brain.api,
        now: () => Date.now(),
        clock: () => performance.now(),
      },
      { utterances, log: saved.log },
    );
    return {
      session,
      speech,
      players: players.map((p, i) => ({ id: p.id, name: p.name, seat: p.seat ?? i })),
      ...(saved.game.you ? { you: saved.game.you } : {}),
      mode: saved.game.mode === 'recorder' ? 'recorder' : 'assist',
      tableShape: saved.game.tableShape ?? 'round',
      regulation: saved.game.regulation,
      knowledge,
      log: () => brain.api.log(),
      close,
    };
  } catch (e) {
    close();
    throw e;
  }
}
