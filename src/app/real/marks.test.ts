import { describe, expect, it } from 'vitest';
import { append, retract, type FactLog } from '@domain/board/log';
import type { Fact, PlayerId } from '@domain/types';
import { seatMarks } from './marks';

const [A, B, C] = ['a', 'b', 'c'] as PlayerId[] as [PlayerId, PlayerId, PlayerId];
const logOf = (...facts: Fact[]): FactLog =>
  facts.reduce<FactLog>((log, fact, i) => append(log, fact, { at: i, status: 'confirmed' }).log, []);

describe('円の席の印（UX-20）', () => {
  it('名乗り・白黒・死因を席ごとに出す', () => {
    const marks = seatMarks(
      [A, B, C],
      logOf(
        { kind: 'co', day: 1, by: A, role: 'seer' },
        { kind: 'divine', day: 1, by: A, target: B, result: 'white' },
        { kind: 'execute', day: 1, target: C },
      ),
    );
    expect(marks).toEqual({
      a: { claim: '占い師', results: [] },
      b: { results: ['white'] },
      c: { results: [], out: '処刑' },
    });
  });

  it('違う結果が出ている人には白と黒の両方を、名乗り直した人には後の役職を出す', () => {
    const marks = seatMarks(
      [A, B, C],
      logOf(
        { kind: 'co', day: 1, by: A, role: 'seer' },
        { kind: 'co', day: 1, by: B, role: 'seer' },
        { kind: 'divine', day: 1, by: A, target: C, result: 'black' },
        { kind: 'divine', day: 1, by: B, target: C, result: 'white' },
        { kind: 'co', day: 2, by: B, role: 'medium' },
      ),
    );
    expect(marks[C]?.results).toEqual(['white', 'black']);
    expect(marks[B]?.claim).toBe('霊能者');
  });

  it('確認待ちと、取り消した事実は印にしない', () => {
    const co = append([], { kind: 'co', day: 1, by: A, role: 'seer' }, { at: 0, status: 'confirmed' });
    const pending = append(
      co.log,
      { kind: 'co', day: 1, by: B, role: 'knight' },
      { at: 1, status: 'pending' },
    );
    expect(seatMarks([A, B, C], pending.log)[A]?.claim).toBe('占い師');
    expect(seatMarks([A, B, C], pending.log)[B]).toEqual({ results: [] });
    expect(seatMarks([A, B, C], retract(pending.log, co.entry.id, 2).log)[A]).toEqual({ results: [] });
  });
});
