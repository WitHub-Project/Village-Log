import { describe, expect, it } from 'vitest';
import { applyFact, emptyBoard } from '../board/board';
import { P } from '../test-support/builders';
import { factId, type Fact, type PlayerId } from '../types';
import { roundInput, roundSets } from '../test-support/round';
import type { CpuIntent } from './intent';
import { factsOfLine, runRound, type RoundResult } from './round';

const day1: Fact[] = [{ kind: 'phase', day: 1, phase: 'day' }];
const seerK = (seer: PlayerId, target: PlayerId) => ({
  [seer]: {
    privateResults: [{ kind: 'divine' as const, day: 1, by: seer, target, result: 'white' as const }],
  },
});

function texts(r: RoundResult) {
  return r.utterances.map((u) => `${u.speaker}:${u.line.setId}:${u.line.text}`);
}

describe('1ラウンドの組み立て', () => {
  it('各 CPU は0〜1回話し、CO・結果報告が先に来る', () => {
    const input = roundInput(day1, { knowledge: seerK(P.B, P.H) });
    const r = runRound(input);
    const speakers = r.utterances.map((u) => u.speaker);
    expect(new Set(speakers).size).toBe(speakers.length);
    expect(r.utterances[0]).toMatchObject({
      speaker: P.B,
      intent: { category: 'roleCo', claimRole: 'seer' },
    });
    expect(r.failures).toEqual([]);
    const priorities = r.utterances.map((u) => u.intent.priority);
    expect([...priorities].sort((a, b) => b - a)).toEqual(priorities);
  });
  it('セリフの中身から事実を作る（占い師 CO と初日の白）', () => {
    const r = runRound(roundInput(day1, { knowledge: seerK(P.B, P.H) }));
    const seer = r.utterances.find((u) => u.speaker === P.B)!;
    expect(seer.line.text).toContain('名H');
    expect(seer.facts).toEqual([
      { kind: 'talk', day: 1, by: P.B, mentions: [P.H] },
      { kind: 'co', day: 1, by: P.B, role: 'seer' },
      { kind: 'divine', day: 1, by: P.B, target: P.H, result: 'white' },
    ]);
  });
  it('同じシードなら同じラウンド、違うシードなら違いうる', () => {
    const a = runRound(roundInput(day1, { seed: 3, knowledge: seerK(P.B, P.H) }));
    const b = runRound(roundInput(day1, { seed: 3, knowledge: seerK(P.B, P.H) }));
    expect(texts(a)).toEqual(texts(b));
    const many = new Set(
      Array.from({ length: 8 }, (_, s) =>
        texts(runRound(roundInput(day1, { seed: s + 10, knowledge: seerK(P.B, P.H) }))).join('|'),
      ),
    );
    expect(many.size).toBeGreaterThan(1);
  });
  it('名指しされた CPU は次のラウンドで必ず答え、答えたら名指しが消える', () => {
    const facts: Fact[] = [...day1, { kind: 'relation', day: 1, from: P.A, to: P.H, type: 'question' }];
    const input = roundInput(facts);
    const r1 = runRound({ ...input, addressed: new Map([[P.H, [{ from: P.A, kind: 'question' }]]]) });
    const h = r1.utterances.find((u) => u.speaker === P.H);
    expect(h?.intent).toMatchObject({ category: 'answer', target: P.A, mustSpeak: true });
    expect(r1.addressed.get(P.H) ?? []).not.toContainEqual({ from: P.A, kind: 'question' });
  });
  it('CPU が CPU を名指ししたら、次のラウンドの名指しに入る', () => {
    for (let seed = 1; seed < 40; seed++) {
      const r = runRound(roundInput(day1, { seed, round: 2 }));
      const named = r.utterances
        .flatMap((u) => u.facts)
        .find(
          (f) => f.kind === 'relation' && (f.type === 'question' || f.type === 'suspect') && f.to !== P.A,
        );
      if (!named || named.kind !== 'relation') continue;
      expect(r.addressed.get(named.to)).toContainEqual({ from: named.from, kind: named.type });
      return;
    }
    throw new Error('名指しのある場面が見つからない');
  });
  it('最近使ったセットは数え上げ、今回使ったものは0に戻す', () => {
    const input = roundInput(day1, { knowledge: seerK(P.B, P.H) });
    const r = runRound({ ...input, recentSets: new Map([[P.B, new Map([['L-031', 0]])]]) });
    const b = r.recentSets.get(P.B)!;
    expect(b.get('L-031')).toBe(1);
    expect(b.get(r.utterances.find((u) => u.speaker === P.B)!.line.setId)).toBe(0);
  });
  it('最後のラウンドは投票宣言（投票先を言った文だけが宣言の事実になる）', () => {
    const r = runRound(
      roundInput(
        [
          ...day1,
          { kind: 'co', day: 1, by: P.B, role: 'seer' },
          { kind: 'divine', day: 1, by: P.B, target: P.E, result: 'black' },
        ],
        { lastRound: true },
      ),
    );
    const decl = r.utterances.flatMap((u) => u.facts).filter((f) => f.kind === 'voteDeclare');
    expect(decl.length).toBeGreaterThan(0);
    for (const u of r.utterances)
      for (const f of u.facts) if (f.kind === 'voteDeclare') expect(u.line.mentions).toContain(f.target);
  });
  it('事実は盤面に足せる', () => {
    const input = roundInput(day1, { knowledge: seerK(P.B, P.H) });
    let board = input.board;
    let n = 100;
    for (const u of runRound(input).utterances)
      for (const f of u.facts) board = applyFact(board, factId(`f${n++}`), f);
    expect(board.cos.some((c) => c.by === P.B && c.role === 'seer')).toBe(true);
    expect(emptyBoard(input.players).cos).toEqual([]);
  });
});

describe('文が言ったことだけを事実にする', () => {
  const set = (id: string) => roundSets.find((s) => s.id === id)!;
  const base: CpuIntent = {
    self: P.D,
    speak: true,
    mustSpeak: true,
    priority: 4,
    category: 'roleCo',
    utterance: 'co',
  };
  const intent: CpuIntent = {
    ...base,
    claimRole: 'seer',
    result: { kind: 'divine', target: P.H, color: 'white' },
    target: P.H,
  };
  it('対抗を偽物と言う文（L-017）は結果を言っていない', () => {
    const facts = factsOfLine(
      2,
      intent,
      set('L-017'),
      { setId: 'L-017', lineId: 'x', text: '', utterance: 'co', mentions: [P.B] },
      'werewolf',
    );
    expect(facts.map((f) => f.kind)).toEqual(['talk', 'co']);
  });
  it('人狼の終盤 CO は本当の役職で、村人がその文を使っても CO にしない', () => {
    const wolf = base;
    const line = { setId: 'L-024', lineId: 'x', text: '', utterance: 'co' as const, mentions: [] };
    expect(factsOfLine(3, wolf, set('L-024'), line, 'werewolf')).toContainEqual({
      kind: 'co',
      day: 3,
      by: P.D,
      role: 'werewolf',
    });
    expect(factsOfLine(3, wolf, set('L-024'), line, 'villager').map((f) => f.kind)).toEqual(['talk']);
  });
  it('関係の文は最初に名前を出した人への関係', () => {
    const q: CpuIntent = { ...base, category: 'question', utterance: 'question', target: P.E };
    expect(
      factsOfLine(
        2,
        q,
        set('L-125'),
        { setId: 'L-125', lineId: 'x', text: '', utterance: 'question', mentions: [P.E] },
        'villager',
      ),
    ).toContainEqual({ kind: 'relation', day: 2, from: P.D, to: P.E, type: 'question' });
  });
});
