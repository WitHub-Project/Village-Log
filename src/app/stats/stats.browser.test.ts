import { afterEach, describe, expect, it } from 'vitest';
import type { GameId } from '@domain/types';
import type { InferenceSummary } from '@workers/brain-core';
import { deleteGame, openDb, type VillageLogDb } from '@storage/schema';
import { createSnapshotter, isBigChange, snapshotsOf, wolfTimeline } from './snapshots';
import { recordSoloGame, soloStatsTable, totals } from './solo-stats';

const opened: VillageLogDb[] = [];
async function db() {
  const d = await openDb(`stats-${crypto.randomUUID()}`);
  opened.push(d);
  return d;
}
afterEach(async () => {
  for (const d of opened.splice(0)) {
    d.close();
    await d.delete();
  }
});

const game = 'g1' as GameId;
const summary = (wolf: Record<string, number>, extra: Partial<InferenceSummary> = {}): InferenceSummary =>
  ({
    wolf,
    status: {},
    claimTruth: { seer: { A: 0.5 } },
    findings: [],
    lines: [],
    zero: false,
    insufficient: false,
    ...extra,
  }) as unknown as InferenceSummary;

describe('推理のスナップショット（APP-04）', () => {
  it('日の終わりと大きな変化のときだけ保存する', async () => {
    const d = await db();
    const s = createSnapshotter(d, game);
    expect(await s.observe(1, summary({ A: 0.3, B: 0.3 }), 10)).toBe(true); // 最初
    expect(await s.observe(1, summary({ A: 0.35, B: 0.3 }), 20)).toBe(false); // 小さな変化
    expect(await s.observe(1, summary({ A: 0.55, B: 0.3 }), 30)).toBe(true); // 人狼度が0.15以上
    expect(
      await s.observe(1, summary({ A: 0.55, B: 0.3 }, { claimTruth: { seer: { A: 0.8 } } as never }), 40),
    ).toBe(true); // 真贋
    expect(
      await s.observe(
        1,
        summary(
          { A: 0.55, B: 0.3 },
          {
            claimTruth: { seer: { A: 0.8 } } as never,
            findings: [{ id: 'C-01', players: ['A', 'F'] }] as never,
          },
        ),
        50,
      ),
    ).toBe(true); // 新しい矛盾
    expect(await s.observe(1, summary({ A: 0.56, B: 0.3 }), 60, true)).toBe(true); // 日の終わりは必ず
    expect(await s.observe(2, summary({ A: 0.9, B: 0.1 }), 70, true)).toBe(true);
    const all = await snapshotsOf(d, game);
    expect(all.map((r) => [r.day, r.seq, r.snapshot.reason])).toEqual([
      [1, 0, 'bigChange'],
      [1, 1, 'bigChange'],
      [1, 2, 'bigChange'],
      [1, 3, 'bigChange'],
      [1, 4, 'endOfDay'],
      [2, 0, 'endOfDay'],
    ]);
    expect(await wolfTimeline(d, game)).toEqual([
      { day: 1, wolf: { A: 0.56, B: 0.3 } },
      { day: 2, wolf: { A: 0.9, B: 0.1 } },
    ]);
  });

  it('再開したら、保存済みの続きの番号から書く。ゲームを消すと消える', async () => {
    const d = await db();
    await createSnapshotter(d, game).observe(1, summary({ A: 0.3 }), 1, true);
    await createSnapshotter(d, game).observe(1, summary({ A: 0.3 }), 2, true);
    expect((await snapshotsOf(d, game)).map((r) => r.seq)).toEqual([0, 1]);
    await deleteGame(d, game);
    expect(await snapshotsOf(d, game)).toEqual([]);
  });

  it('大きな変化の判定', () => {
    const base = { wolf: { A: 0.3 }, claimTruth: {}, findings: [], reason: 'endOfDay' as const };
    expect(isBigChange(undefined, summary({ A: 0.3 }))).toBe(true);
    expect(isBigChange(base, summary({ A: 0.44 }, { claimTruth: {} }))).toBe(false);
    expect(isBigChange(base, summary({ A: 0.45 }, { claimTruth: {} }))).toBe(true);
    expect(isBigChange(base, summary({ A: 0.3, B: 0.2 }, { claimTruth: {} }))).toBe(true); // 新しい人
  });
});

describe('ソロの戦績（APP-04）', () => {
  it('役職×難易度の対戦数と勝ち数、勝率と合計', async () => {
    const d = await db();
    await recordSoloGame(d, { role: 'seer', difficulty: 'normal', won: true });
    await recordSoloGame(d, { role: 'seer', difficulty: 'normal', won: false });
    await recordSoloGame(d, { role: 'werewolf', difficulty: 'hard', won: true });
    const rows = await soloStatsTable(d);
    expect(rows).toHaveLength(18);
    expect(rows.find((r) => r.role === 'seer' && r.difficulty === 'normal')).toEqual({
      role: 'seer',
      difficulty: 'normal',
      games: 2,
      wins: 1,
      winRate: 0.5,
    });
    expect(rows.find((r) => r.role === 'knight' && r.difficulty === 'easy')).toEqual({
      role: 'knight',
      difficulty: 'easy',
      games: 0,
      wins: 0,
    });
    const t = totals(rows);
    expect(t.all).toEqual({ games: 3, wins: 2, winRate: 2 / 3 });
    expect(t.byRole['werewolf']).toEqual({ games: 1, wins: 1, winRate: 1 });
    expect(t.byDifficulty['easy']).toEqual({ games: 0, wins: 0 });
  });
});
