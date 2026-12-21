import { describe, expect, it } from 'vitest';
import { factId, playerId, type Fact } from '../types';
import {
  append,
  confirm,
  confirmedFacts,
  effectiveEntries,
  nextFactId,
  pendingEntries,
  reassignSpeaker,
  reject,
  retract,
  retractedIds,
  withActor,
  type FactLog,
  reassignUtterance,
} from './log';

const A = playerId('A');
const B = playerId('B');
const C = playerId('C');
const coA: Fact = { kind: 'co', day: 1, by: A, role: 'seer' };
const divA: Fact = { kind: 'divine', day: 1, by: A, target: B, result: 'black' };

describe('append', () => {
  it('ID を件数から振り、既定で確定にする', () => {
    const { log, entry } = append([], coA, { at: 10 });
    expect(entry).toEqual({ id: 'f1', at: 10, fact: coA, status: 'confirmed' });
    expect(nextFactId(log)).toBe('f2');
  });
  it('元の発言と確信度を記録する', () => {
    const { entry } = append([], coA, { at: 1, status: 'pending', sourceUtteranceId: 'u1', confidence: 0.6 });
    expect(entry).toMatchObject({ status: 'pending', sourceUtteranceId: 'u1', confidence: 0.6 });
  });
  it('元のログを変えない', () => {
    const log: FactLog = [];
    append(log, coA, { at: 1 });
    expect(log).toHaveLength(0);
  });
  it('取り消しは append では足せない', () => {
    expect(() => append([], { kind: 'retract', factId: factId('f1') }, { at: 1 })).toThrow();
  });
});

describe('retract', () => {
  it('取り消しの事実を足し、盤面に入れる事実から外す', () => {
    let log = append([], coA, { at: 1 }).log;
    log = append(log, divA, { at: 2 }).log;
    const r = retract(log, factId('f1'), 3);
    expect(r.entry.fact).toEqual({ kind: 'retract', factId: 'f1' });
    expect([...retractedIds(r.log)]).toEqual(['f1']);
    expect(confirmedFacts(r.log)).toEqual([divA]);
    expect(r.log).toHaveLength(3);
  });
  it('ない事実・取り消し済み・取り消しそのものは取り消せない', () => {
    const log = retract(append([], coA, { at: 1 }).log, factId('f1'), 2).log;
    expect(() => retract(log, factId('f9'), 3)).toThrow();
    expect(() => retract(log, factId('f1'), 3)).toThrow();
    expect(() => retract(log, factId('f2'), 3)).toThrow();
  });
});

describe('confirm と reject', () => {
  it('確認待ちを確定すると盤面に入る', () => {
    const log = append([], coA, { at: 1, status: 'pending' }).log;
    expect(confirmedFacts(log)).toEqual([]);
    expect(pendingEntries(log)).toHaveLength(1);
    const confirmed = confirm(log, factId('f1'));
    expect(confirmedFacts(confirmed)).toEqual([coA]);
    expect(pendingEntries(confirmed)).toHaveLength(0);
  });
  it('却下すると盤面にも確認待ちにも出ない', () => {
    const log = reject(append([], coA, { at: 1, status: 'pending' }).log, factId('f1'));
    expect(confirmedFacts(log)).toEqual([]);
    expect(pendingEntries(log)).toEqual([]);
  });
  it('確認待ち以外は変えられない', () => {
    const log = append([], coA, { at: 1 }).log;
    expect(() => confirm(log, factId('f1'))).toThrow();
    expect(() => reject(log, factId('f1'))).toThrow();
    expect(() => confirm(log, factId('f5'))).toThrow();
  });
  it('取り消された確認待ちは確認待ちの一覧から消える', () => {
    let log = append([], coA, { at: 1, status: 'pending' }).log;
    log = retract(log, factId('f1'), 2).log;
    expect(pendingEntries(log)).toEqual([]);
  });
});

describe('reassignSpeaker', () => {
  it('取り消しと、新しい話者の事実を足す', () => {
    const log = append([], divA, { at: 1, sourceUtteranceId: 'u7', confidence: 0.95 }).log;
    const r = reassignSpeaker(log, factId('f1'), C, 5);
    expect(r.retracted.fact).toEqual({ kind: 'retract', factId: 'f1' });
    expect(r.added).toMatchObject({ id: 'f3', at: 5, sourceUtteranceId: 'u7', confidence: 0.95 });
    expect(confirmedFacts(r.log)).toEqual([{ ...divA, by: C }]);
  });
  it('確認待ちは確認待ちのまま付け替える', () => {
    const log = append([], coA, { at: 1, status: 'pending' }).log;
    const r = reassignSpeaker(log, factId('f1'), B, 2);
    expect(r.added.status).toBe('pending');
    expect(pendingEntries(r.log).map((e) => e.fact)).toEqual([{ ...coA, by: B }]);
  });
  it('関係の事実は from を付け替える', () => {
    expect(withActor({ kind: 'relation', day: 1, from: A, to: B, type: 'suspect' }, C)).toMatchObject({
      from: C,
    });
  });
  it('主体のない事実は付け替えられない', () => {
    const log = append([], { kind: 'execute', day: 1, target: A }, { at: 1 }).log;
    expect(() => reassignSpeaker(log, factId('f1'), B, 2)).toThrow();
    expect(() => reassignSpeaker(log, factId('f9'), B, 2)).toThrow();
    expect(() => withActor({ kind: 'phase', day: 1, phase: 'day' }, A)).toThrow();
  });
});

describe('reassignUtterance', () => {
  it('1つの発言の事実をまとめて付け替え、却下・取り消し済み・同じ話者・主体のないものは飛ばす', () => {
    let log = append(
      [],
      { kind: 'talk', day: 1, by: A, mentions: [] },
      { at: 1, sourceUtteranceId: 'u1' },
    ).log;
    log = append(log, coA, { at: 1, sourceUtteranceId: 'u1' }).log;
    log = append(log, divA, { at: 1, sourceUtteranceId: 'u1', status: 'pending' }).log;
    log = append(log, { ...coA, by: B }, { at: 1, sourceUtteranceId: 'u2' }).log;
    log = reject(log, factId('f3'));
    const r = reassignUtterance(log, 'u1', C, 9);
    expect(r.entries.map((e) => e.fact.kind)).toEqual(['retract', 'talk', 'retract', 'co']);
    expect(confirmedFacts(r.log)).toEqual([
      { ...coA, by: B },
      { kind: 'talk', day: 1, by: C, mentions: [] },
      { ...coA, by: C },
    ]);
    expect(reassignUtterance(r.log, 'u1', C, 10).entries).toEqual([]);
    expect(reassignUtterance(r.log, 'none', C, 10).entries).toEqual([]);
  });
});

describe('effectiveEntries', () => {
  it('ログの順を保つ', () => {
    let log = append([], coA, { at: 1 }).log;
    log = append(log, divA, { at: 2, status: 'pending' }).log;
    log = append(log, { kind: 'nonCo', day: 1, by: C }, { at: 3 }).log;
    log = confirm(log, factId('f2'));
    expect(effectiveEntries(log).map((e) => e.id)).toEqual(['f1', 'f2', 'f3']);
  });
});
