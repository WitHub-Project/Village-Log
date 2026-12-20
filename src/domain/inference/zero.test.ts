import { describe, expect, it } from 'vitest';
import { append, type FactLog } from '../board';
import { firstPlayers, P, regulationOf } from '../test-support/builders';
import { EMPTY_KNOWLEDGE, type Fact } from '../types';
import { diagnoseZero } from './zero';

const { A, B, C, D, E } = P;
const five = regulationOf({ werewolf: 1, madman: 1, seer: 1, villager: 2 });
const players = firstPlayers(5);

function logOf(facts: Fact[]): FactLog {
  return facts.reduce<FactLog>((log, f, i) => append(log, f, { at: i }).log, []);
}

describe('内訳が0件のときの入力誤りの候補', () => {
  it('内訳が残っていれば null', () => {
    expect(
      diagnoseZero(players, logOf([{ kind: 'co', day: 1, by: A, role: 'seer' }]), EMPTY_KNOWLEDGE, five),
    ).toBeNull();
  });
  it('占い師 CO が3人（人狼陣営2人では足りない）: どの CO を外しても内訳が残る', () => {
    const log = logOf([
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'co', day: 1, by: B, role: 'seer' },
      { kind: 'co', day: 1, by: C, role: 'seer' },
      { kind: 'co', day: 1, by: D, role: 'seer' },
    ]);
    const d = diagnoseZero(players, log, EMPTY_KNOWLEDGE, five)!;
    expect(d.suspects.map((s) => s.entry.fact)).toEqual([
      { kind: 'co', day: 1, by: D, role: 'seer' },
      { kind: 'co', day: 1, by: C, role: 'seer' },
      { kind: 'co', day: 1, by: B, role: 'seer' },
    ]);
    for (const s of d.suspects) expect(s.count).toBeGreaterThan(0);
    expect(d.recent).toHaveLength(4);
  });
  it('襲撃された人に黒: 原因の1件（黒の結果か襲撃）だけが候補になる', () => {
    const log = logOf([
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'divine', day: 1, by: A, target: E, result: 'black' },
      { kind: 'talk', day: 1, by: B, mentions: [C] },
      { kind: 'attack', day: 2, target: E },
    ]);
    // A しか占い師を名乗っていないので、A が偽なら本物の占い師は潜伏。内訳は残る。そこで霊能のない5人村で、A を本物に固定する
    const k = { self: A, role: 'seer' as const, privateResults: [] };
    const d = diagnoseZero(players, log, k, five)!;
    expect(d.suspects.map((s) => s.entry.fact.kind)).toEqual(['attack', 'divine']);
    expect(d.recent.map((e) => e.fact.kind)).toEqual(['attack', 'divine', 'co']);
  });
  it('1件外すだけでは直らないときは、候補なしで直近の一覧だけ', () => {
    const log = logOf([
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'co', day: 1, by: B, role: 'seer' },
      { kind: 'co', day: 1, by: C, role: 'seer' },
      { kind: 'co', day: 1, by: D, role: 'seer' },
      { kind: 'co', day: 1, by: E, role: 'seer' },
    ]);
    const d = diagnoseZero(players, log, EMPTY_KNOWLEDGE, five, { recent: 2 })!;
    expect(d.suspects).toEqual([]);
    expect(d.recent.map((e) => (e.fact.kind === 'co' ? e.fact.by : undefined))).toEqual([E, D]);
  });
  it('件数の上限', () => {
    const log = logOf([
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'co', day: 1, by: B, role: 'seer' },
      { kind: 'co', day: 1, by: C, role: 'seer' },
      { kind: 'co', day: 1, by: D, role: 'seer' },
    ]);
    expect(diagnoseZero(players, log, EMPTY_KNOWLEDGE, five, { maxSuspects: 1 })!.suspects).toHaveLength(1);
    expect(diagnoseZero(players, log, EMPTY_KNOWLEDGE, five, { lookback: 2 })!.suspects).toHaveLength(2);
  });
});
