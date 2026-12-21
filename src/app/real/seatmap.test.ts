import { describe, expect, it } from 'vitest';
import { pickSeatAt, seatModels } from './seatmap';

const players = Array.from({ length: 8 }, (_, i) => `p${i + 1}`);

describe('座席マップの判定（REAL-04）', () => {
  it('あなたは真下、時計回りに並び、向かいほど振動が長い', () => {
    const seats = seatModels(players, 'round');
    expect(seats[0]).toMatchObject({ id: 'p1', angle: 90 });
    expect(seats[4]!.angle).toBeCloseTo(270);
    expect(seats[4]!.vibrateMs).toBeGreaterThan(seats[1]!.vibrateMs);
  });

  it('短い移動は話者未定、方向で選び、死亡した人は選ばない', () => {
    const seats = seatModels(players, 'round');
    const all = new Set(players);
    expect(pickSeatAt(seats, all, 10, 5, null)).toBeNull();
    // 真上（向かい）へ
    expect(pickSeatAt(seats, all, 0, -100, null)).toBe('p5');
    const noP5 = new Set(players.filter((p) => p !== 'p5'));
    expect(['p4', 'p6']).toContain(pickSeatAt(seats, noP5, 0, -100, null));
  });
});
