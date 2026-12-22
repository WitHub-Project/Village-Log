import { describe, expect, it } from 'vitest';
import { alivePlayers } from '../board/board';
import { append } from '../board/log';
import { apply, awaiting, boardOf, runToInput } from '../gm/engine';
import { regulationOf } from '../test-support/builders';
import { playSolo, scriptedCommand, soloGame } from '../test-support/solo';
import type { Fact, PlayerId } from '../types';
import { settledRoles } from './brain';

const nine = regulationOf(
  { werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 },
  { firstNightSeer: 'random-white' },
);

describe('CPU の判断をつないだソロ', () => {
  it('最後まで進み、必ず話すはずの意図が文にならないことはない', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { state, brain } = soloGame({ regulation: nine, seed });
      const end = playSolo(state, brain).state;
      expect(end.clock.phase).toBe('ended');
      expect(brain.failures).toEqual([]);
      expect(brain.utterances.length).toBeGreaterThan(0);
    }
  });
  it('本物の占い師の CPU は初日に CO して結果を言う', () => {
    let found = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const { state, brain } = soloGame({ regulation: nine, seed, yourRole: 'villager' });
      const end = playSolo(state, brain).state;
      const seer = end.players.find((p) => end.secrets.roles[p] === 'seer')!;
      const board = boardOf(end);
      if (board.cos.some((c) => c.by === seer && c.role === 'seer')) found++;
      expect(
        board.results
          .filter((r) => r.by === seer)
          .every((r) =>
            end.secrets.knowledge[seer]!.privateResults.some(
              (p) => p.kind === r.kind && p.target === r.target && p.result === r.result,
            ),
          ),
      ).toBe(true);
    }
    expect(found).toBeGreaterThan(5);
  });
  it('あなたが人狼のとき、仲間の CPU それぞれの襲撃の希望を候補の中から出す（UI-06）', () => {
    let checked = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const { state, brain } = soloGame({ regulation: nine, seed, yourRole: 'werewolf' });
      let s = state;
      for (let i = 0; i < 2000; i++) {
        const w = awaiting(s);
        if (w.kind === 'night' && w.action === 'attack') {
          const wishes = brain.mateWishes({ state: s, board: boardOf(s), rng: s.rng(s.seed) }, w.candidates);
          const mates = s.secrets.knowledge[s.you]!.wolfMates ?? [];
          const alive = new Set(w.candidates);
          for (const [mate, target] of Object.entries(wishes)) {
            expect(mates).toContain(mate);
            expect(alive.has(target)).toBe(true);
            expect(s.secrets.roles[target]).not.toBe('werewolf');
          }
          checked++;
          break;
        }
        const c = scriptedCommand(s);
        if (!c) break;
        s = apply(s, c, brain);
      }
    }
    expect(checked).toBeGreaterThan(5);
  });
  it('騙りの方針はゲームの初めに1回だけ決める', () => {
    const { state, brain } = soloGame({ regulation: nine, seed: 3 });
    expect(brain.fakePlan(state)).toBe(brain.fakePlan(state));
  });
});

describe('先読みの破棄（checkpoint）', () => {
  it('先に1つ話させて戻しても、戻さずに進めたときと同じゲームになる', () => {
    const plain = soloGame({ regulation: nine, seed: 5 });
    const end = playSolo(plain.state, plain.brain).state;

    const spec = soloGame({ regulation: nine, seed: 5 });
    let s = spec.state;
    let speculated = 0;
    for (let i = 0; i < 2000; i++) {
      const c = scriptedCommand(s);
      if (!c) break;
      if (awaiting(s).kind === 'talk') {
        // 次の発言を先読みして、捨てる
        const restore = spec.brain.checkpoint();
        apply(s, { type: 'nextLine' }, spec.brain);
        restore();
        speculated++;
      }
      s = apply(s, c, spec.brain);
    }
    expect(speculated).toBeGreaterThan(0);
    expect(s.log).toEqual(end.log);
    expect(spec.brain.utterances).toEqual(plain.brain.utterances);
  });
});

describe('あなたの質問への受け答え（UX-08）', () => {
  it('質問した CPU がすぐ答え、そのあと同じ質問に答え直さない', () => {
    const { state, brain } = soloGame({ regulation: nine, seed: 4, yourRole: 'villager' });
    let s = runToInput(state, brain);
    const you = s.you;
    const to = s.players[1]!;
    const before = brain.utterances.length;
    s = apply(
      s,
      {
        type: 'ask',
        facts: [{ fact: { kind: 'relation', day: s.clock.day, from: you, to, type: 'question' } }],
        to: [to],
        topic: 'suspect',
      },
      brain,
    );
    expect(brain.utterances[before]).toMatchObject({
      speaker: to,
      intent: { category: 'answer', target: you, topic: 'suspect' },
    });
    expect(s.round).toBe(0);
    const next = brain.utterances.length;
    apply(s, { type: 'nextRound' }, brain);
    expect(
      brain.utterances
        .slice(next)
        .some((u) => u.speaker === to && u.intent.category === 'answer' && u.intent.target === you),
    ).toBe(false);
  });
  it('みんなへの質問には、生きている CPU が全員答える', () => {
    const { state, brain } = soloGame({ regulation: nine, seed: 6, yourRole: 'villager' });
    const s = runToInput(state, brain);
    const cpus = alivePlayers(boardOf(s)).filter((p) => p !== s.you);
    const before = brain.utterances.length;
    apply(
      s,
      {
        type: 'ask',
        facts: [{ fact: { kind: 'talk', day: s.clock.day, by: s.you, mentions: [] } }],
        to: cpus,
      },
      brain,
    );
    expect(brain.utterances.slice(before).map((u) => u.speaker)).toEqual(cpus);
  });
});

describe('途中からの再開と取り消し（UX-15）', () => {
  const talk = (yourRole: 'villager', seed: number) => {
    const game = soloGame({ regulation: nine, seed, yourRole });
    return { ...game, state: runToInput(game.state, game.brain) };
  };
  it('保存した記録だけから作り直した CPU も、質問に答え、最後まで進める', () => {
    const { state, brain } = talk('villager', 4);
    let s = state;
    for (let i = 0; i < 5; i++) s = apply(s, { type: 'nextLine' }, brain);
    const to = s.players[1]!;
    const question: Fact = { kind: 'relation', day: s.clock.day, from: s.you, to, type: 'question' };
    s = apply(s, { type: 'say', facts: [{ fact: question }] }, brain);
    // 別の CPU（再読み込みのあと）は、保存した記録を聞き直す
    const again = soloGame({ regulation: nine, seed: 4, yourRole: 'villager' }).brain;
    const next = apply(s, { type: 'nextLine' }, again);
    expect(again.utterances[0]).toMatchObject({ speaker: to, to: s.you, intent: { category: 'answer' } });
    expect(playSolo(next, again).state.clock.phase).toBe('ended');
    expect(again.failures).toEqual([]);
  });
  it('あなたが取り消した発言には、だれも返事をしない', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const { state, brain } = talk('villager', seed);
      const to = state.players[1]!;
      const question: Fact = {
        kind: 'relation',
        day: state.clock.day,
        from: state.you,
        to,
        type: 'question',
      };
      let s = apply(state, { type: 'say', facts: [{ fact: question }] }, brain);
      s = apply(s, { type: 'retract', ids: [s.log.at(-1)!.id] }, brain);
      const from = brain.utterances.length;
      for (let i = 0; i < 4; i++) s = apply(s, { type: 'nextLine' }, brain);
      expect(brain.utterances.slice(from).some((u) => u.to === state.you && u.intent.reply)).toBe(false);
    }
  });
});

describe('対抗が出なかった役職（ADR 0024）', () => {
  it('名乗ったのが1人だけで、ほかの人が半分以上話してから', () => {
    const { state } = soloGame({ regulation: nine, seed: 1 });
    const [a, b, ...rest] = state.players as [PlayerId, PlayerId, ...PlayerId[]];
    const withFacts = (facts: Fact[]) => {
      const log = facts.reduce((l, f) => append(l, f, { at: 0 }).log, state.log);
      const s = { ...state, log };
      return settledRoles(s, boardOf(s));
    };
    const co = (by: PlayerId): Fact => ({ kind: 'co', day: 1, by, role: 'medium' });
    const talk = (by: PlayerId): Fact => ({ kind: 'talk', day: 1, by, mentions: [] });
    expect(withFacts([])).toEqual([]);
    expect(withFacts([co(a), ...rest.slice(0, 4).map(talk)])).toEqual([]);
    expect(withFacts([co(a), ...rest.slice(0, 5).map(talk)])).toEqual(['medium']);
    expect(withFacts([co(a), ...Array.from({ length: 9 }, () => talk(a))])).toEqual([]);
    expect(withFacts([co(a), co(b), ...rest.map(talk)])).toEqual([]);
  });
});
