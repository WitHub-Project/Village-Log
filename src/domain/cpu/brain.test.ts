import { describe, expect, it } from 'vitest';
import { boardOf } from '../gm/engine';
import { regulationOf } from '../test-support/builders';
import { playSolo, soloGame } from '../test-support/solo';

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
  it('騙りの方針はゲームの初めに1回だけ決める', () => {
    const { state, brain } = soloGame({ regulation: nine, seed: 3 });
    expect(brain.fakePlan(state)).toBe(brain.fakePlan(state));
  });
});
