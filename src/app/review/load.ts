import { initialKnowledge } from '@domain/gm/deal';
import type { GameId, Knowledge, PlayerId, Role } from '@domain/types';
import { loadSavedGame } from '@storage/games';
import { createSecretVault } from '@storage/secret-vault';
import type { VillageLogDb } from '@storage/schema';
import { appContent, contentOf } from '../content/store';
import { appDb } from '../shell';
import { soloStatsTable, totals, type SoloStatsRow } from '../stats/solo-stats';
import { LEVEL_KEY, type UserLevel } from '../settings';
import { getSetting } from '@storage/schema';
import { keyMoments, type KeyMoment } from './moments';
import { buildReview, type Review, type ReviewInput } from './review';

/**
 * 振り返りの画面が読むもの（UI-09。仕様 6.7）。終わったゲームだけ。
 * 知識はゲームの後に公開した秘匿状態から読み、なければ役職から作る（リアルの村など）。
 */
export type ReviewLoad =
  | { readonly kind: 'missing' }
  | { readonly kind: 'playing' }
  | { readonly kind: 'noRoles' }
  | {
      readonly kind: 'ready';
      readonly review: Review;
      /** 勝負どころ（ADV-08）。 */
      readonly moments: readonly KeyMoment[];
      readonly pillar: 'solo' | 'real';
      readonly endedAt?: number;
      readonly winner?: 'village' | 'wolf';
    };

export async function loadReview(gameId: string, db?: VillageLogDb): Promise<ReviewLoad> {
  const id = gameId as GameId;
  const d = db ?? (await appDb());
  const saved = await loadSavedGame(d, id);
  if (!saved) return { kind: 'missing' };
  if (saved.game.status !== 'ended') return { kind: 'playing' };
  const players = [...saved.players].sort((a, b) => (a.seat ?? 0) - (b.seat ?? 0));
  const ids = players.map((p) => p.id);
  const roles: Record<PlayerId, Role> = {};
  for (const p of players) if (p.role) roles[p.id] = p.role;
  const you = saved.game.you ?? ids[0];
  if (!you || Object.keys(roles).length !== ids.length) return { kind: 'noRoles' };

  const opened = await createSecretVault(d)
    .open<Record<PlayerId, Knowledge>>(id, 'knowledge')
    .catch(() => undefined);
  const knowledge = opened ?? initialKnowledge(ids, roles);
  const boot = await appContent();
  const rules = contentOf(boot, 'rules');
  const input: ReviewInput = {
    players: ids,
    names: Object.fromEntries(players.map((p) => [p.id, p.name])),
    roles,
    you,
    log: saved.log,
    regulation: saved.game.regulation,
    knowledge,
    rules,
    ...(saved.game.winner ? { winner: saved.game.winner } : {}),
  };
  const review = buildReview(input);
  const level = await getSetting<UserLevel>(d, LEVEL_KEY, 'beginner');
  const moments = keyMoments(input, review, { advices: contentOf(boot, 'advices'), rules, level });
  return {
    kind: 'ready',
    review,
    moments,
    pillar: saved.game.pillar,
    ...(saved.game.endedAt !== undefined ? { endedAt: saved.game.endedAt } : {}),
    ...(saved.game.winner ? { winner: saved.game.winner } : {}),
  };
}

export interface SoloStatsView {
  readonly rows: readonly SoloStatsRow[];
  readonly totals: ReturnType<typeof totals>;
}

/** 戦績（F-21）。 */
export async function loadSoloStats(db?: VillageLogDb): Promise<SoloStatsView> {
  const rows = await soloStatsTable(db ?? (await appDb()));
  return { rows, totals: totals(rows) };
}
