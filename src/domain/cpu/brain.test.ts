import { describe, expect, it } from 'vitest';
import { apply, awaiting, boardOf } from '../gm/engine';
import { regulationOf } from '../test-support/builders';
import { playSolo, scriptedCommand, soloGame } from '../test-support/solo';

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
  it('先に1ラウンド話させて戻しても、戻さずに進めたときと同じゲームになる', () => {
    const plain = soloGame({ regulation: nine, seed: 5 });
    const end = playSolo(plain.state, plain.brain).state;

    const spec = soloGame({ regulation: nine, seed: 5 });
    let s = spec.state;
    let speculated = 0;
    for (let i = 0; i < 2000; i++) {
      const c = scriptedCommand(s);
      if (!c) break;
      if (awaiting(s).kind === 'talk') {
        // 次のラウンドを先読みして、捨てる
        const restore = spec.brain.checkpoint();
        apply(s, { type: 'nextRound' }, spec.brain);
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
