import { initialKnowledge } from '@domain/gm/deal';
import { EMPTY_KNOWLEDGE, type GameId, type Knowledge, type PlayerId, type Role } from '@domain/types';
import { finishGame, loadSavedGame } from '@storage/games';
import { createSecretVault } from '@storage/secret-vault';
import type { VillageLogDb } from '@storage/schema';
import { appContent, contentOf } from '../content/store';
import { appDb } from '../shell';
import { soloStatsTable, totals, type SoloStatsRow } from '../stats/solo-stats';
import { LEVEL_KEY, type UserLevel } from '../settings';
import { getSetting, putSetting } from '@storage/schema';
import { closeRealPlay } from '../real/play';
import { keyMoments, type KeyMoment } from './moments';
import { buildReview, wolfRanking, type Review, type ReviewInput } from './review';

/**
 * 振り返りの画面が読むもの（UI-09。仕様 6.7）。終わったゲームだけ。
 * 知識はゲームの後に公開した秘匿状態から読み、なければ役職から作る（リアルの村など）。
 */
export type ReviewLoad =
  | { readonly kind: 'missing' }
  | { readonly kind: 'playing' }
  | { readonly kind: 'noRoles' }
  | {
      /** リアルの村: 実際の役職と勝ち負けを入れてから振り返る（REAL-12・F-13）。 */
      readonly kind: 'enterRoles';
      readonly players: readonly { readonly id: string; readonly name: string }[];
      readonly roles: Readonly<Record<Role, number>>;
      /** 分かっている役職（あなたと人狼の仲間）。 */
      readonly known: Readonly<Record<string, Role>>;
    }
  | {
      readonly kind: 'ready';
      readonly review: Review;
      /** 人狼度の当たり方（仕様 11.1）。 */
      readonly ranking: ReturnType<typeof wolfRanking>;
      /** アドバイスの「使った／役に立った」（端末内だけ）。 */
      readonly feedback: AdviceFeedback;
      /** 勝負どころ（ADV-08）。 */
      readonly moments: readonly KeyMoment[];
      readonly pillar: 'solo' | 'real';
      readonly endedAt?: number;
      readonly winner?: 'village' | 'wolf';
    };

const OBSERVER = '記録係' as PlayerId;

export async function loadReview(gameId: string, db?: VillageLogDb): Promise<ReviewLoad> {
  const id = gameId as GameId;
  const d = db ?? (await appDb());
  const saved = await loadSavedGame(d, id);
  if (!saved) return { kind: 'missing' };
  const players = [...saved.players].sort((a, b) => (a.seat ?? 0) - (b.seat ?? 0));
  const ids = players.map((p) => p.id);
  const roles: Record<PlayerId, Role> = {};
  for (const p of players) if (p.role) roles[p.id] = p.role;
  const complete = Object.keys(roles).length === ids.length;
  if (saved.game.pillar === 'real' && (saved.game.status !== 'ended' || !complete)) {
    const mine = await d.knowledge.where('gameId').equals(id).first();
    const known: Record<string, Role> = {};
    if (mine?.knowledge.self && mine.knowledge.role) known[mine.knowledge.self] = mine.knowledge.role;
    for (const m of mine?.knowledge.wolfMates ?? []) known[m] = 'werewolf';
    return {
      kind: 'enterRoles',
      players: players.map((p) => ({ id: p.id, name: p.name })),
      roles: saved.game.regulation.roles,
      known,
    };
  }
  if (saved.game.status !== 'ended') return { kind: 'playing' };
  // 記録係の村は席にいない見る人として振り返る（誰かの役職の知識を使わない）
  const you = saved.game.you ?? (saved.game.pillar === 'real' ? OBSERVER : ids[0]);
  if (!you || !complete) return { kind: 'noRoles' };

  const opened = await createSecretVault(d)
    .open<Record<PlayerId, Knowledge>>(id, 'knowledge')
    .catch(() => undefined);
  const mine = saved.game.you ? await d.knowledge.where('gameId').equals(id).first() : undefined;
  const knowledge: Record<PlayerId, Knowledge> = {
    ...(opened ?? initialKnowledge(ids, roles)),
    ...(you === OBSERVER ? { [OBSERVER]: EMPTY_KNOWLEDGE } : {}),
    // リアルの村のあなたは、入れておいた知識（夜の結果など）を使う
    ...(mine && !opened ? { [you]: mine.knowledge } : {}),
  };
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
    ranking: wolfRanking(review, saved.game.you),
    feedback: await getSetting<AdviceFeedback>(d, feedbackKey(gameId), {}),
    moments,
    pillar: saved.game.pillar,
    ...(saved.game.endedAt !== undefined ? { endedAt: saved.game.endedAt } : {}),
    ...(saved.game.winner ? { winner: saved.game.winner } : {}),
  };
}

/** アドバイスごとの「使った／役に立った」（仕様 11.1。送信しない）。 */
export type AdviceFeedback = Readonly<Record<string, { readonly used?: boolean; readonly helped?: boolean }>>;
const feedbackKey = (id: string) => `adviceFeedback:${id}`;

export async function saveAdviceFeedback(
  gameId: string,
  adviceId: string,
  mark: 'used' | 'helped',
  on: boolean,
  db?: VillageLogDb,
): Promise<AdviceFeedback> {
  const d = db ?? (await appDb());
  const cur = await getSetting<AdviceFeedback>(d, feedbackKey(gameId), {});
  const next = { ...cur, [adviceId]: { ...cur[adviceId], [mark]: on } };
  await putSetting(d, feedbackKey(gameId), next);
  return next;
}

/**
 * リアルの村の結果を入れる（実際の役職と勝ち負け）。構成と合わなければ直すところを返す。
 * 入れたらゲームを終わりにする。
 */
export async function saveRealResult(
  gameId: string,
  roles: Readonly<Record<string, Role>>,
  winner: 'village' | 'wolf',
  now: number,
  db?: VillageLogDb,
): Promise<string[]> {
  const d = db ?? (await appDb());
  const id = gameId as GameId;
  const saved = await loadSavedGame(d, id);
  if (!saved) return ['この対局は見つかりません'];
  const errors: string[] = [];
  const missing = saved.players.filter((p) => !roles[p.id]);
  if (missing.length) errors.push(`役職を選んでいない人がいます（${missing.map((p) => p.name).join('・')}）`);
  const want = saved.game.regulation.roles;
  const got: Record<string, number> = {};
  for (const p of saved.players) if (roles[p.id]) got[roles[p.id]!] = (got[roles[p.id]!] ?? 0) + 1;
  if (!missing.length && Object.entries(want).some(([r, n]) => (got[r] ?? 0) !== n))
    errors.push('役職の人数が村の構成と合いません');
  if (errors.length) return errors;
  await d.transaction('rw', d.players, d.games, async () => {
    for (const p of saved.players) await d.players.update([id, p.id], { role: roles[p.id]! });
    await finishGame(d, id, { endedAt: now, winner });
  });
  closeRealPlay();
  return [];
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
