import { describe, expect, it } from 'vitest';
import { append, type FactLog } from '@domain/board/log';
import { playerId, type Fact, type PlayerId } from '@domain/types';
import { summarize } from './summary';

const [A, B, C, D] = ['A', 'B', 'C', 'D'].map(playerId) as [PlayerId, PlayerId, PlayerId, PlayerId];
const logOf = (facts: Fact[]): FactLog =>
  facts.reduce<FactLog>((log, f, i) => append(log, f, { at: i }).log, []);
const nameOf = (p: string) => `${p}さん`;

describe('summarize', () => {
  it('名乗っている人と、その人が言った結果をまとめ、撤回した人は外す', () => {
    const log = logOf([
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'divine', day: 1, by: A, target: B, result: 'white' },
      { kind: 'co', day: 1, by: C, role: 'medium' },
      { kind: 'coWithdraw', day: 1, by: C },
    ]);
    expect(summarize([A, B, C, D], log, 1, nameOf).claims).toEqual([
      {
        by: A,
        name: 'Aさん',
        role: 'seer',
        label: '占い師',
        results: [{ target: 'Bさん', result: 'white' }],
      },
    ]);
  });

  it('朝の知らせは、その朝に襲われた人と前の日に処刑された人', () => {
    const log = logOf([
      { kind: 'execute', day: 1, target: A },
      { kind: 'attack', day: 2, target: B },
      { kind: 'execute', day: 2, target: C },
    ]);
    expect(summarize([A, B, C, D], log, 2, nameOf).morning).toEqual({ day: 2, victim: B, executed: A });
    // 誰も襲われなかった朝
    expect(summarize([A, B, C, D], log, 3, nameOf).morning).toEqual({ day: 3, executed: C });
  });
});
