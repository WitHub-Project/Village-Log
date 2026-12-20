import type { InferenceSummary } from '@workers/brain-core';
import type { GameId } from '@domain/types';
import type { InferenceRecord, VillageLogDb } from '@storage/schema';

/**
 * 推理のスナップショット（APP-04。設計 9）。振り返り用に、日の終わりと大きな変化のときだけ inferences に保存する。
 */
export interface InferenceSnapshot {
  /** 表示用の人狼度。 */
  readonly wolf: Readonly<Record<string, number>>;
  readonly claimTruth: InferenceSummary['claimTruth'];
  /** 矛盾の ID と人。 */
  readonly findings: readonly { readonly id: string; readonly players: readonly string[] }[];
  /** なぜ保存したか。 */
  readonly reason: 'endOfDay' | 'bigChange';
}

/** 大きな変化（人狼度か真贋のどれかがこれだけ動いた）。 */
export const BIG_CHANGE = 0.15;

const findingKey = (f: { readonly id: string; readonly players: readonly string[] }) =>
  `${f.id}:${f.players.join(',')}`;

function maxShift(a: Readonly<Record<string, number>>, b: Readonly<Record<string, number>>): number {
  let m = 0;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)]))
    m = Math.max(m, Math.abs((a[k] ?? 0) - (b[k] ?? 0)));
  return m;
}

/** 前に保存したものから大きく変わったか（人狼度・真贋の変化か、新しい矛盾）。 */
export function isBigChange(
  prev: InferenceSnapshot | undefined,
  next: InferenceSummary,
  threshold = BIG_CHANGE,
): boolean {
  if (!prev) return true;
  if (maxShift(prev.wolf, next.wolf) >= threshold) return true;
  for (const role of new Set([...Object.keys(prev.claimTruth), ...Object.keys(next.claimTruth)]))
    if (maxShift(prev.claimTruth[role] ?? {}, next.claimTruth[role] ?? {}) >= threshold) return true;
  const before = new Set(prev.findings.map(findingKey));
  return next.findings.some((f) => !before.has(findingKey(f)));
}

export interface Snapshotter {
  /** 推理のたびに呼ぶ。保存したら true。 */
  observe(day: number, summary: InferenceSummary, at: number, endOfDay?: boolean): Promise<boolean>;
}

export function createSnapshotter(db: VillageLogDb, gameId: GameId, threshold = BIG_CHANGE): Snapshotter {
  let last: InferenceSnapshot | undefined;
  const seqs = new Map<number, number>();
  return {
    async observe(day, summary, at, endOfDay = false) {
      if (!endOfDay && !isBigChange(last, summary, threshold)) return false;
      if (seqs.get(day) === undefined) {
        const saved = await db.inferences
          .where('[gameId+day+seq]')
          .between([gameId, day, 0], [gameId, day, Infinity])
          .count();
        seqs.set(day, saved);
      }
      const seq = seqs.get(day)!;
      const snapshot: InferenceSnapshot = {
        wolf: summary.wolf,
        claimTruth: summary.claimTruth,
        findings: summary.findings.map((f) => ({ id: f.id, players: f.players })),
        reason: endOfDay ? 'endOfDay' : 'bigChange',
      };
      const record: InferenceRecord = { gameId, day, seq, at, snapshot };
      await db.inferences.put(record);
      seqs.set(day, seq + 1);
      last = snapshot;
      return true;
    },
  };
}

/** ゲームのスナップショット（日・順の順）。 */
export async function snapshotsOf(
  db: VillageLogDb,
  gameId: GameId,
): Promise<(InferenceRecord & { readonly snapshot: InferenceSnapshot })[]> {
  const rows = await db.inferences.where('gameId').equals(gameId).toArray();
  return rows
    .sort((a, b) => a.day - b.day || a.seq - b.seq)
    .map((r) => ({ ...r, snapshot: r.snapshot as InferenceSnapshot }));
}

/** 日の終わりの人狼度の推移（振り返りのグラフ用）。 */
export async function wolfTimeline(
  db: VillageLogDb,
  gameId: GameId,
): Promise<{ day: number; wolf: Readonly<Record<string, number>> }[]> {
  const all = await snapshotsOf(db, gameId);
  const byDay = new Map<number, Readonly<Record<string, number>>>();
  for (const r of all) byDay.set(r.day, r.snapshot.wolf);
  return [...byDay].map(([day, wolf]) => ({ day, wolf }));
}
