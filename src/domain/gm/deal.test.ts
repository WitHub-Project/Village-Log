import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { firstPlayers, P, regulationOf } from '../test-support/builders';
import { testRng } from '../test-support/rng';
import { countRoles, ROLES, type PlayerId, type Role } from '../types';
import { deal, firstNightReveal, withPrivateResults } from './deal';

const nine = regulationOf(
  { werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 },
  { firstNightSeer: 'random-white' },
);
const players = firstPlayers(9);

describe('配役', () => {
  it('同じシードなら同じ配役、役職数はレギュレーションどおり', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xffffffff }), (seed) => {
        const a = deal({ players, regulation: nine, seed, rng: testRng });
        const b = deal({ players, regulation: nine, seed, rng: testRng });
        expect(a.roles).toEqual(b.roles);
        expect(countRoles(Object.values(a.roles))).toEqual(nine.roles);
      }),
    );
  });
  it('シードが違えば配役も変わる', () => {
    const deals = new Set(
      Array.from({ length: 20 }, (_, s) =>
        JSON.stringify(deal({ players, regulation: nine, seed: s, rng: testRng }).roles),
      ),
    );
    expect(deals.size).toBeGreaterThan(10);
  });
  it('人狼は仲間を知り、他の人は知らない', () => {
    const s = deal({ players, regulation: nine, seed: 3, rng: testRng });
    const wolves = players.filter((p) => s.roles[p] === 'werewolf');
    for (const p of players) {
      const k = s.knowledge[p]!;
      expect(k.self).toBe(p);
      expect(k.role).toBe(s.roles[p]);
      if (s.roles[p] === 'werewolf') expect(k.wolfMates).toEqual(wolves.filter((w) => w !== p));
      else expect(k.wolfMates).toBeUndefined();
      expect(k.privateResults).toEqual([]);
    }
  });
  it('あなたの役職を指定できる（ほかの配役もレギュレーションどおり）', () => {
    for (const role of ROLES) {
      if (nine.roles[role] === 0) continue;
      for (let seed = 0; seed < 5; seed++) {
        const s = deal({ players, regulation: nine, seed, rng: testRng, you: P.A, yourRole: role });
        expect(s.roles[P.A]).toBe(role);
        expect(countRoles(Object.values(s.roles))).toEqual(nine.roles);
      }
    }
  });
  it('いない役職や参加していない人の指定、人数の違いは拒む', () => {
    const five = regulationOf({ werewolf: 1, villager: 4 });
    expect(() =>
      deal({ players: firstPlayers(5), regulation: five, seed: 1, rng: testRng, you: P.A, yourRole: 'seer' }),
    ).toThrow();
    expect(() => deal({ players, regulation: nine, seed: 1, rng: testRng, yourRole: 'seer' })).toThrow();
    expect(() => deal({ players: firstPlayers(8), regulation: nine, seed: 1, rng: testRng })).toThrow();
  });
});

describe('初日の夜', () => {
  it('random-white: 占い師に、自分以外の人狼でない人を白として知らせる（同じシードなら同じ人）', async () => {
    await fc.assert(
      fc.property(fc.nat(), (seed) => {
        const s = firstNightReveal(
          deal({ players, regulation: nine, seed, rng: testRng }),
          nine,
          seed,
          testRng,
        );
        const seer = players.find((p) => s.roles[p] === 'seer')!;
        const [r] = s.knowledge[seer]!.privateResults;
        expect(r).toMatchObject({ kind: 'divine', day: 1, by: seer, result: 'white' });
        const target = (r as { target: PlayerId }).target;
        expect(target).not.toBe(seer);
        expect(s.roles[target]).not.toBe<Role>('werewolf');
        const again = firstNightReveal(
          deal({ players, regulation: nine, seed, rng: testRng }),
          nine,
          seed,
          testRng,
        );
        expect(again.knowledge[seer]).toEqual(s.knowledge[seer]);
        for (const p of players) if (p !== seer) expect(s.knowledge[p]!.privateResults).toEqual([]);
      }),
    );
  });
  it('free と none では何もしない。占い師のいない村でも何もしない', () => {
    const s = deal({ players, regulation: nine, seed: 1, rng: testRng });
    expect(firstNightReveal(s, { ...nine, firstNightSeer: 'free' }, 1, testRng)).toBe(s);
    expect(firstNightReveal(s, { ...nine, firstNightSeer: 'none' }, 1, testRng)).toBe(s);
    const plain = regulationOf({ werewolf: 1, villager: 4 }, { firstNightSeer: 'random-white' });
    const p = deal({ players: firstPlayers(5), regulation: plain, seed: 1, rng: testRng });
    expect(firstNightReveal(p, plain, 1, testRng)).toBe(p);
  });
  it('本人だけが知る結果を足す', () => {
    const s = deal({ players, regulation: nine, seed: 1, rng: testRng });
    const r = { kind: 'guard' as const, day: 2, by: P.A, target: P.B };
    expect(withPrivateResults(s, new Map([[P.A, [r]]])).knowledge[P.A]!.privateResults).toEqual([r]);
    expect(withPrivateResults(s, new Map())).toBe(s);
    expect(() => withPrivateResults(s, new Map([['Z' as PlayerId, [r]]]))).toThrow();
  });
});
