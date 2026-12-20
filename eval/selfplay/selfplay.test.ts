import { describe, expect, it } from 'vitest';
import { SELFPLAY_PRESETS } from './presets';
import { playGame, runSelfplay, summarize, totalBreakdowns } from './selfplay';

describe('自動対戦（CPU-15）', () => {
  it('プリセット×難易度で、破綻なく終わる', () => {
    const s = runSelfplay({
      games: 4,
      presets: [5, 7, 9, 12],
      difficulties: ['easy', 'normal', 'hard'],
      seed: 100,
      presetTable: SELFPLAY_PRESETS,
    });
    expect(s).toHaveLength(12);
    for (const c of s) {
      expect(totalBreakdowns(c), JSON.stringify(c.examples)).toBe(0);
      expect(c.averageDays).toBeGreaterThan(0);
    }
    // 48戦（12人村を含む）。CI の遅い機械でも足りるように長めにする
  }, 60_000);
  it('同じシードなら同じ結果', () => {
    const a = playGame(SELFPLAY_PRESETS[9]!, 'normal', 5);
    const b = playGame(SELFPLAY_PRESETS[9]!, 'normal', 5);
    expect({ ...a, ms: 0 }).toEqual({ ...b, ms: 0 });
  });
  it('集計（破綻は勝率から外し、例を残す）', () => {
    const s = summarize('テスト', 'normal', [
      { seed: 1, winner: 'village', days: 3, topHits: [1, 0.5], ms: 10 },
      { seed: 2, winner: 'wolf', days: 5, topHits: [0], ms: 20 },
      { seed: 3, days: 2, topHits: [], ms: 5, breakdown: { kind: 'exception', message: 'x' } },
    ]);
    expect(s).toMatchObject({
      games: 3,
      villageWins: 1,
      villageWinRate: 0.5,
      averageDays: 4,
      breakdowns: { exception: 1, stall: 0, lineFailure: 0 },
    });
    expect(s.wolvesInTopRate).toBeCloseTo(0.5);
    expect(s.examples).toEqual([{ seed: 3, kind: 'exception', message: 'x' }]);
  });
  it('プリセットがなければ例外', () => {
    expect(() =>
      runSelfplay({
        games: 1,
        presets: [99],
        difficulties: ['normal'],
        seed: 1,
        presetTable: SELFPLAY_PRESETS,
      }),
    ).toThrow('プリセット');
  });
});
