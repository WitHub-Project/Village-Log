import { describe, expect, it } from 'vitest';
import { alivePlayers } from '../board/board';
import { judgeWinner } from '../rules/victory';
import { firstPlayers, P, regulationOf } from '../test-support/builders';
import { testRng } from '../test-support/rng';
import type { Fact, Regulation } from '../types';
import {
  apply,
  awaiting,
  boardOf,
  linesPerRound,
  nightCandidates,
  roleOf,
  runToInput,
  startSolo,
  type SoloBrain,
  type SoloState,
} from './engine';
import { pick } from './rng';

/** ランダムに動く仮の CPU。 */
const randomBrain: SoloBrain = {
  talk: ({ state, board, rng }): Fact[] => [
    {
      kind: 'talk',
      day: state.clock.day,
      by: pick(
        rng,
        alivePlayers(board).filter((p) => p !== state.you),
      ),
      mentions: [pick(rng, board.players)],
    },
  ],
  vote: ({ rng }, _voter, candidates) => pick(rng, candidates),
  night: ({ rng }, _actor, _kind, candidates) => pick(rng, candidates),
};

const PRESETS: Regulation[] = [
  regulationOf({ werewolf: 1, seer: 1, madman: 1, villager: 2 }, { firstNightSeer: 'random-white' }),
  regulationOf({ werewolf: 1, seer: 1, villager: 3 }, { firstNightSeer: 'free', firstNightAttack: true }),
  regulationOf(
    { werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 },
    { firstNightSeer: 'random-white' },
  ),
  regulationOf(
    { werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 },
    { runoffTie: 'random', consecutiveGuard: true },
  ),
  regulationOf(
    { werewolf: 3, seer: 1, medium: 1, knight: 1, madman: 1, villager: 5 },
    { firstNightSeer: 'random-white' },
  ),
];
const total = (r: Regulation) => Object.values(r.roles).reduce((a, b) => a + b, 0);

function start(
  regulation: Regulation,
  seed: number,
  extra: Partial<Parameters<typeof startSolo>[0]> = {},
): SoloState {
  const players = firstPlayers(total(regulation));
  return startSolo({ players, you: players[0]!, regulation, seed, rng: testRng, rounds: 3, ...extra });
}

/** あなたもランダムに入力して、最後まで進める。 */
function playOut(state: SoloState, seed: number, limit = 5000): { state: SoloState; steps: number } {
  const rng = testRng(seed ^ 0x9e3779b9);
  let s = state;
  for (let steps = 0; steps < limit; steps++) {
    const w = awaiting(s);
    if (w.kind === 'ended') return { state: s, steps };
    if (w.kind === 'auto') s = apply(s, { type: 'advance' }, randomBrain);
    else if (w.kind === 'talk')
      s = apply(s, { type: rng.float() < 0.3 ? 'toVote' : 'nextRound' }, randomBrain);
    else if (w.kind === 'vote') s = apply(s, { type: 'vote', target: pick(rng, w.candidates) }, randomBrain);
    else s = apply(s, { type: 'night', target: pick(rng, w.candidates) }, randomBrain);
  }
  throw new Error(`終わらない（seed ${seed}）`);
}

describe('ランダムな CPU で1,000ゲーム', () => {
  it('必ず終わり、勝敗は生存者の役職と合う', () => {
    let village = 0;
    for (let g = 0; g < 1000; g++) {
      const regulation = PRESETS[g % PRESETS.length]!;
      const { state } = playOut(start(regulation, g + 1), g + 1);
      const board = boardOf(state);
      const alive = alivePlayers(board);
      expect(state.clock.phase).toBe('ended');
      expect(state.winner).toBe(judgeWinner(alive.map((p) => roleOf(state, p))));
      expect(state.log.at(-1)?.fact).toEqual({ kind: 'phase', day: state.clock.day, phase: 'ended' });
      if (state.winner === 'village') village++;
    }
    expect(village).toBeGreaterThan(0);
    expect(village).toBeLessThan(1000);
    // 網羅率を測りながらだと、端末によって既定の5秒を超える
  }, 60_000);
});

describe('進行', () => {
  const nine = PRESETS[2]!;
  it('初日の夜 → 朝（初日の襲撃なしは平和な朝）→ 昼の議論で止まる', () => {
    const s = runToInput(start(nine, 5), randomBrain);
    expect(s.clock).toEqual({ day: 1, phase: 'day' });
    expect(awaiting(s)).toEqual({ kind: 'talk' });
    expect(boardOf(s).deaths).toEqual([]);
    const seer = s.players.find((p) => roleOf(s, p) === 'seer')!;
    expect(s.secrets.knowledge[seer]!.privateResults).toHaveLength(1);
  });
  it('議論はラウンド数に達するか「投票へ」で投票に進む', () => {
    let s = runToInput(start(nine, 5), randomBrain);
    for (let i = 0; i < 2; i++) s = apply(s, { type: 'nextRound' }, randomBrain);
    expect(s.clock.phase).toBe('day');
    s = apply(s, { type: 'nextRound' }, randomBrain);
    expect(s.clock.phase).toBe('vote');
    const t = apply(runToInput(start(nine, 5), randomBrain), { type: 'toVote' }, randomBrain);
    expect(t.clock.phase).toBe('vote');
  });
  it('発言は1つずつ進み、決まった数でラウンドが終わる。議論が終わったら、次の1つで投票に進む', () => {
    let s = runToInput(start(nine, 5), randomBrain);
    const talks = (x: SoloState) => x.log.filter((e) => e.fact.kind === 'talk').length;
    const quota = linesPerRound(s);
    expect(quota).toBe(6);
    for (let i = 1; i < quota; i++) {
      s = apply(s, { type: 'nextLine' }, randomBrain);
      expect([talks(s), s.round, s.spoken]).toEqual([i, 0, i]);
    }
    s = apply(s, { type: 'nextLine' }, randomBrain);
    expect([talks(s), s.round, s.spoken]).toEqual([quota, 1, 0]);
    // 最後のラウンドは全員が投票先を言えるだけ取る
    expect(linesPerRound({ ...s, round: s.rounds - 1 })).toBe(8);
    while (s.round < s.rounds) s = apply(s, { type: 'nextLine' }, randomBrain);
    // 終わっても、あなたが話す時間がある
    expect(awaiting(s)).toEqual({ kind: 'talk' });
    const said = talks(s);
    s = apply(s, { type: 'nextLine' }, randomBrain);
    expect(s.clock.phase).toBe('vote');
    expect(talks(s)).toBe(said);
  });
  it('だれも話すことがなければ、ラウンドを終える', () => {
    const s = runToInput(start(nine, 5), randomBrain);
    expect(apply(s, { type: 'nextLine' }, { ...randomBrain, talk: () => [] })).toMatchObject({
      round: 1,
      spoken: 0,
    });
  });
  it('あなたの発言は事実として残る（確認待ちも）', () => {
    const s0 = runToInput(start(nine, 5), randomBrain);
    const s = apply(
      s0,
      {
        type: 'say',
        facts: [
          { fact: { kind: 'co', day: 1, by: P.A, role: 'seer' } },
          {
            fact: { kind: 'relation', day: 1, from: P.A, to: P.B, type: 'suspect' },
            status: 'pending',
            confidence: 0.6,
          },
        ],
      },
      randomBrain,
    );
    expect(s.log.slice(-2).map((e) => e.status)).toEqual(['confirmed', 'pending']);
    expect(boardOf(s).cos).toEqual([expect.objectContaining({ by: P.A, role: 'seer' })]);
  });
  it('投票 → 処刑 → 夜 → 朝。霊能者は処刑された人の結果を知る', () => {
    let s = apply(runToInput(start(nine, 11), randomBrain), { type: 'toVote' }, randomBrain);
    const w = awaiting(s);
    expect(w.kind).toBe('vote');
    s = apply(s, { type: 'vote', target: P.B }, randomBrain);
    s = runToInput(s, randomBrain);
    const executed = boardOf(s).deaths.find((d) => d.cause === 'execute');
    if (s.clock.phase === 'ended') return;
    const medium = s.players.find((p) => roleOf(s, p) === 'medium')!;
    if (executed && executed.target !== medium && s.clock.day === 2)
      expect(s.secrets.knowledge[medium]!.privateResults).toContainEqual(
        expect.objectContaining({ kind: 'medium', target: executed.target }),
      );
  });
  it('同じシードと同じ入力なら同じ流れ', () => {
    const a = playOut(start(nine, 42), 42).state;
    const b = playOut(start(nine, 42), 42).state;
    expect(a.log).toEqual(b.log);
    expect(a.secrets).toEqual(b.secrets);
  });
  it('あなたが占い師なら夜に占い先を待つ（自分と死者は候補にない）', () => {
    let s = runToInput(start(nine, 3, { yourRole: 'seer' }), randomBrain);
    s = runToInput(apply(s, { type: 'toVote' }, randomBrain), randomBrain);
    const v = awaiting(s);
    if (v.kind === 'vote')
      s = runToInput(apply(s, { type: 'vote', target: v.candidates[0]! }, randomBrain), randomBrain);
    const w = awaiting(s);
    if (w.kind !== 'night') return;
    expect(w.action).toBe('divine');
    expect(w.candidates).not.toContain(s.you);
    expect(w.candidates.every((p) => alivePlayers(boardOf(s)).includes(p))).toBe(true);
    const after = runToInput(apply(s, { type: 'night', target: w.candidates[0]! }, randomBrain), randomBrain);
    expect(
      after.secrets.knowledge[s.you]!.privateResults.some(
        (r) => r.kind === 'divine' && r.target === w.candidates[0],
      ),
    ).toBe(true);
  });
  it('連続ガードなしの村では、前の夜に守った人を候補から外す', () => {
    let s = start(nine, 9, { yourRole: 'knight' });
    for (let i = 0; i < 400 && s.clock.phase !== 'ended'; i++) {
      const w = awaiting(s);
      if (w.kind === 'night' && w.action === 'guard') {
        if (s.previousGuard !== undefined) expect(w.candidates).not.toContain(s.previousGuard);
        s = apply(s, { type: 'night', target: w.candidates[0]! }, randomBrain);
      } else if (w.kind === 'auto') s = apply(s, { type: 'advance' }, randomBrain);
      else if (w.kind === 'talk') s = apply(s, { type: 'toVote' }, randomBrain);
      else if (w.kind === 'vote') s = apply(s, { type: 'vote', target: w.candidates.at(-1)! }, randomBrain);
      else if (w.kind === 'night') s = apply(s, { type: 'night', target: w.candidates[0]! }, randomBrain);
    }
    expect(s.clock.phase).toBe('ended');
    expect(nightCandidates(s, s.you, 'guard')).toEqual([]);
  });
  it('質問すると、ラウンドを進めずに質問された CPU が答える（UX-08）', () => {
    const s0 = runToInput(start(nine, 5), randomBrain);
    const asks: unknown[] = [];
    const brain: SoloBrain = {
      ...randomBrain,
      reply: ({ state }, ask) => {
        asks.push(ask);
        return ask.to.map((by): Fact => ({ kind: 'talk', day: state.clock.day, by, mentions: [state.you] }));
      },
    };
    const question: Fact = { kind: 'relation', day: 1, from: P.A, to: P.B, type: 'question' };
    const s = apply(s0, { type: 'ask', facts: [{ fact: question }], to: [P.B], topic: 'vote' }, brain);
    expect(asks).toEqual([{ to: [P.B], topic: 'vote' }]);
    expect(s.round).toBe(s0.round);
    expect(s.log.slice(-2).map((e) => e.fact)).toEqual([
      question,
      { kind: 'talk', day: 1, by: P.B, mentions: [P.A] },
    ]);
    // reply のない CPU は答えない
    expect(apply(s0, { type: 'ask', facts: [{ fact: question }], to: [P.B] }, randomBrain).log).toHaveLength(
      s0.log.length + 1,
    );
    expect(() => apply(s0, { type: 'ask', facts: [], to: [P.A] }, brain)).toThrow('質問の相手');
    expect(() => apply(s0, { type: 'ask', facts: [], to: [] }, brain)).toThrow('質問の相手');
  });
  it('訂正すると、あなたの直前の発言を取り消す（UX-08）', () => {
    const s0 = runToInput(start(nine, 5), randomBrain);
    const s1 = apply(
      s0,
      { type: 'say', facts: [{ fact: { kind: 'co', day: 1, by: P.A, role: 'seer' } }] },
      randomBrain,
    );
    const id = s1.log.at(-1)!.id;
    expect(boardOf(s1).cos).toHaveLength(1);
    const s2 = apply(s1, { type: 'retract', ids: [id] }, randomBrain);
    expect(boardOf(s2).cos).toEqual([]);
    expect(s2.log.at(-1)!.fact).toEqual({ kind: 'retract', factId: id });
    expect(() => apply(s2, { type: 'retract', ids: [id] }, randomBrain)).toThrow('取り消せる事実がない');
    const cpu = s0.log.find((e) => e.fact.kind === 'phase')!.id;
    expect(() => apply(s1, { type: 'retract', ids: [cpu] }, randomBrain)).toThrow('あなたの発言でない');
    const v = apply(s1, { type: 'toVote' }, randomBrain);
    expect(() => apply(v, { type: 'retract', ids: [id] }, randomBrain)).toThrow('訂正できない');
  });
  it('投票の前なら議論へ戻れる。決選と投票した後は戻れない（UX-12）', () => {
    const s0 = runToInput(start(nine, 5), randomBrain);
    const v = apply(s0, { type: 'toVote' }, randomBrain);
    const back = apply(v, { type: 'backToTalk' }, randomBrain);
    expect(back.clock).toEqual({ day: 1, phase: 'day' });
    expect(awaiting(back)).toEqual({ kind: 'talk' });
    expect(back.round).toBe(s0.round);
    expect(back.log.at(-1)!.fact).toEqual({ kind: 'phase', day: 1, phase: 'day' });
    // 戻った後も、話して、もう一度投票へ進める
    expect(awaiting(apply(back, { type: 'toVote' }, randomBrain)).kind).toBe('vote');
    // ラウンドを使い切って投票に来たときは、あと1ラウンドだけ残す
    let used = s0;
    while (awaiting(used).kind === 'talk') used = apply(used, { type: 'nextRound' }, randomBrain);
    const again = apply(used, { type: 'backToTalk' }, randomBrain);
    expect(again.round).toBe(again.rounds - 1);
    const voted = apply(again, { type: 'nextRound' }, randomBrain);
    expect(awaiting(voted).kind).toBe('vote');
    // 議論中・投票した後・決選は戻れない
    expect(() => apply(s0, { type: 'backToTalk' }, randomBrain)).toThrow('議論に戻れない');
    const cast = apply(v, { type: 'vote', target: P.B }, randomBrain);
    expect(() => apply(cast, { type: 'backToTalk' }, randomBrain)).toThrow('議論に戻れない');
    expect(() =>
      apply(
        { ...v, clock: { day: 1, phase: 'runoff' }, runoffCandidates: [P.B, P.C] },
        { type: 'backToTalk' },
        randomBrain,
      ),
    ).toThrow('議論に戻れない');
  });
  it('受け付けない入力は例外', () => {
    const s = runToInput(start(nine, 5), randomBrain);
    expect(() => apply(s, { type: 'vote', target: P.B }, randomBrain)).toThrow('投票できない');
    expect(() => apply(s, { type: 'advance' }, randomBrain)).toThrow('入力を待っている');
    expect(() => start(nine, 1, { rounds: 2 })).toThrow('ラウンド');
    const v = apply(s, { type: 'toVote' }, randomBrain);
    expect(() => apply(v, { type: 'vote', target: P.A }, randomBrain)).toThrow('候補にない');
  });
});
