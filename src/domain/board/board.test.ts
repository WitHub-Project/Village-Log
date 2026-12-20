import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { factId, playerId, type Fact, type FactEntry, type PlayerId, type Role } from '../types';
import {
  activeCos,
  advanceBoard,
  alivePlayers,
  buildBoard,
  claimants,
  claimedRole,
  declarationsOn,
  emptyBoard,
  isAlive,
  isPeacefulMorning,
  resultsBy,
  votesOn,
} from './board';
import { append, confirm, effectiveEntries, pendingEntries, reject, retract, type FactLog } from './log';

const [A, B, C, D, E, F] = ['A', 'B', 'C', 'D', 'E', 'F'].map(playerId) as [
  PlayerId,
  PlayerId,
  PlayerId,
  PlayerId,
  PlayerId,
  PlayerId,
];
const players = [A, B, C, D, E, F];

function logOf(facts: Fact[]): FactLog {
  return facts.reduce<FactLog>((log, f, i) => append(log, f, { at: i }).log, []);
}

describe('buildBoard', () => {
  it('段階・生死・死因・死亡日', () => {
    const board = buildBoard(
      players,
      logOf([
        { kind: 'phase', day: 1, phase: 'day' },
        { kind: 'execute', day: 1, target: A },
        { kind: 'phase', day: 2, phase: 'morning' },
        { kind: 'attack', day: 2, target: B },
        { kind: 'suddenDeath', day: 2, target: C },
      ]),
    );
    expect(board.day).toBe(2);
    expect(board.phase).toBe('morning');
    expect(alivePlayers(board)).toEqual([D, E, F]);
    expect(board.status[A]).toEqual({ alive: false, death: { cause: 'execute', day: 1 } });
    expect(board.status[B]?.death).toEqual({ cause: 'attack', day: 2 });
    expect(isAlive(board, C)).toBe(false);
    expect(isAlive(board, playerId('Z'))).toBe(false);
  });

  it('二度目の死亡は記録だけ残し、最初の死因を保つ', () => {
    const board = buildBoard(
      players,
      logOf([
        { kind: 'execute', day: 1, target: A },
        { kind: 'attack', day: 2, target: A },
      ]),
    );
    expect(board.status[A]?.death?.cause).toBe('execute');
    expect(board.deaths).toHaveLength(2);
  });

  it('CO と撤回・名乗り直し', () => {
    const board = buildBoard(
      players,
      logOf([
        { kind: 'co', day: 1, by: A, role: 'seer' },
        { kind: 'co', day: 1, by: B, role: 'seer' },
        { kind: 'co', day: 2, by: B, role: 'knight' },
        { kind: 'co', day: 1, by: C, role: 'medium' },
        { kind: 'coWithdraw', day: 2, by: C },
        { kind: 'nonCo', day: 1, by: D },
      ]),
    );
    expect(claimants(board, 'seer')).toEqual([A]);
    expect(claimants(board, 'knight')).toEqual([B]);
    expect(claimedRole(board, C)).toBeUndefined();
    expect(board.cos.find((c) => c.by === C)?.withdrawnDay).toBe(2);
    expect(activeCos(board).map((c) => c.role)).toEqual(['seer', 'knight']);
    expect(board.nonCo.map((n) => n.by)).toEqual([D]);
  });

  it('占い・霊能の結果、護衛の申告、投票と宣言', () => {
    const board = buildBoard(
      players,
      logOf([
        { kind: 'divine', day: 1, by: A, target: B, result: 'white' },
        { kind: 'divine', day: 2, by: A, target: C, result: 'black' },
        { kind: 'medium', day: 2, by: D, target: E, result: 'white' },
        { kind: 'guardClaim', day: 2, by: F, target: A },
        { kind: 'voteDeclare', day: 1, by: B, target: C },
        { kind: 'voteDeclare', day: 1, by: B, target: D },
        { kind: 'vote', day: 1, by: B, target: E, runoff: false },
        { kind: 'vote', day: 1, by: C, target: E, runoff: false },
        { kind: 'vote', day: 1, by: B, target: C, runoff: true },
      ]),
    );
    expect(resultsBy(board, A).map((r) => r.result)).toEqual(['white', 'black']);
    expect(resultsBy(board, A, 'medium')).toEqual([]);
    expect(resultsBy(board, D, 'medium')).toHaveLength(1);
    expect(board.guardClaims).toHaveLength(1);
    expect(declarationsOn(board, 1).map((d) => d.target)).toEqual([D]);
    expect(votesOn(board, 1).map((v) => `${v.by}>${v.target}`)).toEqual(['B>E', 'C>E']);
    expect(votesOn(board, 1, true).map((v) => v.target)).toEqual([C]);
  });

  it('発言回数・言及回数・意見の変更', () => {
    const board = buildBoard(
      players,
      logOf([
        { kind: 'talk', day: 1, by: A, mentions: [B, B, C, A] },
        { kind: 'talk', day: 1, by: A, mentions: [] },
        { kind: 'relation', day: 1, from: A, to: B, type: 'suspect' },
        { kind: 'relation', day: 1, from: A, to: B, type: 'suspect' },
        { kind: 'relation', day: 1, from: A, to: B, type: 'question' },
        { kind: 'relation', day: 2, from: A, to: B, type: 'defend' },
        { kind: 'relation', day: 2, from: C, to: B, type: 'agree' },
      ]),
    );
    expect(board.stats[A]).toEqual({ talks: 2, mentions: 2, mentioned: 0, opinionChanges: 1 });
    expect(board.stats[B]).toMatchObject({ mentioned: 1 });
    expect(board.opinionChanges).toEqual([
      expect.objectContaining({ from: A, to: B, before: 'negative', after: 'positive', day: 2 }),
    ]);
    expect(board.stances[C]?.[B]).toBe('positive');
    expect(board.relations).toHaveLength(5);
  });

  it('取り消し・確認待ち・却下の事実は入れない', () => {
    let log = logOf([
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'execute', day: 1, target: B },
    ]);
    log = retract(log, factId('f2'), 9).log;
    log = append(log, { kind: 'co', day: 1, by: C, role: 'seer' }, { at: 10, status: 'pending' }).log;
    log = append(log, { kind: 'co', day: 1, by: D, role: 'medium' }, { at: 11, status: 'pending' }).log;
    log = reject(log, factId('f5'));
    const board = buildBoard(players, log);
    expect(isAlive(board, B)).toBe(true);
    expect(claimants(board, 'seer')).toEqual([A]);
    expect(claimants(board, 'medium')).toEqual([]);
    expect(buildBoard(players, confirm(log, factId('f4'))).cos.map((c) => c.by)).toEqual([A, C]);
  });

  it('平和な朝', () => {
    const board = buildBoard(
      players,
      logOf([
        { kind: 'phase', day: 2, phase: 'morning' },
        { kind: 'attack', day: 2, target: A },
        { kind: 'phase', day: 3, phase: 'morning' },
      ]),
    );
    expect(isPeacefulMorning(board, 2)).toBe(false);
    expect(isPeacefulMorning(board, 3)).toBe(true);
    expect(isPeacefulMorning(board, 4)).toBeUndefined();
    expect(isPeacefulMorning(board, 0)).toBeUndefined();
    expect(isPeacefulMorning(emptyBoard(players), 1)).toBeUndefined();
  });
});

// ---- 性質テスト: 増分更新と作り直しが一致する ----

const pid = fc.constantFrom(...players);
const day = fc.integer({ min: 0, max: 4 });
const role = fc.constantFrom<Role>('villager', 'seer', 'medium', 'knight', 'werewolf', 'madman');
const color = fc.constantFrom<'white' | 'black'>('white', 'black');
const factArb: fc.Arbitrary<Fact> = fc.oneof(
  fc.record({ kind: fc.constant('co' as const), day, by: pid, role }),
  fc.record({ kind: fc.constant('coWithdraw' as const), day, by: pid }),
  fc.record({ kind: fc.constant('nonCo' as const), day, by: pid }),
  fc.record({ kind: fc.constant('divine' as const), day, by: pid, target: pid, result: color }),
  fc.record({ kind: fc.constant('medium' as const), day, by: pid, target: pid, result: color }),
  fc.record({ kind: fc.constant('guardClaim' as const), day, by: pid, target: pid }),
  fc.record({ kind: fc.constant('voteDeclare' as const), day, by: pid, target: pid }),
  fc.record({ kind: fc.constant('vote' as const), day, by: pid, target: pid, runoff: fc.boolean() }),
  fc.record({
    kind: fc.constantFrom('execute' as const, 'attack' as const, 'suddenDeath' as const),
    day,
    target: pid,
  }),
  fc.record({
    kind: fc.constant('relation' as const),
    day,
    from: pid,
    to: pid,
    type: fc.constantFrom(
      'suspect' as const,
      'defend' as const,
      'agree' as const,
      'object' as const,
      'question' as const,
      'answer' as const,
    ),
  }),
  fc.record({ kind: fc.constant('talk' as const), day, by: pid, mentions: fc.array(pid, { maxLength: 3 }) }),
  fc.record({
    kind: fc.constant('phase' as const),
    day,
    phase: fc.constantFrom('morning' as const, 'day' as const, 'vote' as const, 'night' as const),
  }),
);

type Op =
  { op: 'append'; fact: Fact; pending: boolean } | { op: 'confirm' | 'reject' | 'retract'; pick: number };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.record({ op: fc.constant('append' as const), fact: factArb, pending: fc.boolean() }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      op: fc.constantFrom('confirm' as const, 'reject' as const, 'retract' as const),
      pick: fc.nat(),
    }),
  },
);

describe('増分更新', () => {
  it('どんな操作の列でも、1件ずつの更新と作り直しが一致する', async () => {
    await fc.assert(
      fc.property(fc.array(opArb, { maxLength: 60 }), (ops) => {
        let log: FactLog = [];
        let board = emptyBoard(players);
        for (const o of ops) {
          let entry: FactEntry | undefined;
          if (o.op === 'append') {
            const r = append(log, o.fact, { at: log.length, status: o.pending ? 'pending' : 'confirmed' });
            log = r.log;
            entry = r.entry;
          } else if (o.op === 'retract') {
            const effective = effectiveEntries(log);
            const target = effective[o.pick % Math.max(1, effective.length)];
            if (!target) continue;
            const r = retract(log, target.id, log.length);
            log = r.log;
            entry = r.entry;
          } else {
            const pending = pendingEntries(log);
            const target = pending[o.pick % Math.max(1, pending.length)];
            if (!target) continue;
            log = o.op === 'confirm' ? confirm(log, target.id) : reject(log, target.id);
            entry = log.find((e) => e.id === target.id);
          }
          board = advanceBoard(board, log, entry!);
          expect(board).toEqual(buildBoard(players, log));
        }
      }),
      { numRuns: 300 },
    );
  });
});
