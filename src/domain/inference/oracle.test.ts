import { describe, expect, it } from 'vitest';
import { boardOf, ids, P, regulationOf } from '../test-support/builders';
import { EMPTY_KNOWLEDGE, type Knowledge } from '../types';
import { oracleInfer } from './oracle';

const { A, B, C, D, E, F } = P;
const p4 = [A, B, C, D];
const p5 = [A, B, C, D, E];
const close = (x: number | undefined, y: number) => expect(x).toBeCloseTo(y, 10);

describe('oracleInfer（手で数えられる小さな村）', () => {
  it('1. 4人村・情報なし: 誰でも1/4', () => {
    const r = oracleInfer(boardOf(p4, []), EMPTY_KNOWLEDGE, regulationOf({ werewolf: 1, villager: 3 }));
    expect(r.count).toBe(4);
    for (const p of p4) close(r.wolf[p], 0.25);
  });

  it('2. 自分が村人なら残り3人で1/3', () => {
    const k: Knowledge = { self: A, role: 'villager', privateResults: [] };
    const r = oracleInfer(boardOf(p4, []), k, regulationOf({ werewolf: 1, villager: 3 }));
    expect(r.count).toBe(3);
    close(r.wolf[A], 0);
    close(r.wolf[B], 1 / 3);
  });

  it('3. 襲撃された人は人狼でない', () => {
    const r = oracleInfer(
      boardOf(p4, [{ kind: 'attack', day: 2, target: B }]),
      EMPTY_KNOWLEDGE,
      regulationOf({ werewolf: 1, villager: 3 }),
    );
    expect(r.count).toBe(3);
    close(r.wolf[B], 0);
    close(r.wolf[A], 1 / 3);
  });

  it('4. 占い師 CO の黒出し（村人陣営は騙らない）', () => {
    const board = boardOf(p5, [
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'divine', day: 1, by: A, target: B, result: 'black' },
    ]);
    const r = oracleInfer(board, EMPTY_KNOWLEDGE, regulationOf({ werewolf: 1, seer: 1, villager: 3 }));
    expect(r.count).toBe(5);
    close(r.wolf[A], 4 / 5);
    close(r.wolf[B], 1 / 5);
    close(r.wolf[C], 0);
    close(r.claimTruth.seer[A], 1 / 5);
  });

  it('5. 同じ盤面で、村人も騙れる設定', () => {
    const board = boardOf(p5, [
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'divine', day: 1, by: A, target: B, result: 'black' },
    ]);
    const r = oracleInfer(
      board,
      EMPTY_KNOWLEDGE,
      regulationOf({ werewolf: 1, seer: 1, villager: 3 }, { villagersNeverLie: false }),
    );
    expect(r.count).toBe(17);
    close(r.wolf[A], 4 / 17);
    close(r.wolf[B], 4 / 17);
    close(r.wolf[C], 3 / 17);
  });

  it('6. 占い師の対抗 CO（狂人あり）', () => {
    const board = boardOf(p5, [
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'co', day: 1, by: B, role: 'seer' },
    ]);
    const r = oracleInfer(
      board,
      EMPTY_KNOWLEDGE,
      regulationOf({ werewolf: 1, madman: 1, seer: 1, villager: 2 }),
    );
    expect(r.count).toBe(18);
    close(r.wolf[A], 1 / 3);
    close(r.wolf[C], 2 / 18);
    close(r.madman[A], 1 / 3);
    close(r.claimTruth.seer[A], 1 / 3);
    close(r.claimTruth.seer[B], 1 / 3);
  });

  it('7. 自分の私的な結果と矛盾する盤面は内訳0件', () => {
    const board = boardOf(p5, [{ kind: 'co', day: 1, by: A, role: 'seer' }]);
    const k: Knowledge = {
      self: C,
      role: 'seer',
      privateResults: [{ kind: 'divine', day: 1, by: C, target: A, result: 'white' }],
    };
    const r = oracleInfer(board, k, regulationOf({ werewolf: 1, seer: 1, villager: 3 }));
    expect(r.count).toBe(0);
    expect(r.logWeight).toBe(-Infinity);
    close(r.wolf[A], 0);
  });

  it('8. 人狼は仲間を知っている', () => {
    const p6 = [A, B, C, D, E, F];
    const k: Knowledge = { self: A, role: 'werewolf', wolfMates: [B], privateResults: [] };
    const r = oracleInfer(boardOf(p6, []), k, regulationOf({ werewolf: 2, villager: 4 }));
    expect(r.count).toBe(1);
    close(r.wolf[A], 1);
    close(r.wolf[B], 1);
    close(r.wolf[C], 0);
  });

  it('9. 霊能の黒で人狼が全滅するなら、その霊能者は偽物（ゲームが続いている）', () => {
    const board = boardOf(p5, [
      { kind: 'execute', day: 1, target: C },
      { kind: 'co', day: 2, by: D, role: 'medium' },
      { kind: 'medium', day: 2, by: D, target: C, result: 'black' },
    ]);
    const r = oracleInfer(board, EMPTY_KNOWLEDGE, regulationOf({ werewolf: 1, medium: 1, villager: 3 }));
    expect(r.count).toBe(4);
    close(r.wolf[D], 1);
    close(r.claimTruth.medium[D], 0);
  });

  it('10. 倍率（人狼の組だけに掛ける）', () => {
    const r = oracleInfer(boardOf(p4, []), EMPTY_KNOWLEDGE, regulationOf({ werewolf: 1, villager: 3 }), {
      logMultipliers: { [A]: Math.log(3) },
    });
    close(r.wolf[A], 0.5);
    close(r.wolf[B], 1 / 6);
    close(r.logWeight, Math.log(6));
  });

  it('11. 倍率を掛ける範囲（人狼だけ・人狼陣営）', () => {
    const reg = regulationOf({ werewolf: 1, madman: 1, villager: 2 });
    const opts = { logMultipliers: { [A]: Math.log(2) } };
    const wolves = oracleInfer(boardOf(p4, []), EMPTY_KNOWLEDGE, reg, { ...opts, multiplierScope: 'wolves' });
    const side = oracleInfer(boardOf(p4, []), EMPTY_KNOWLEDGE, reg, { ...opts, multiplierScope: 'wolfSide' });
    expect(wolves.count).toBe(12);
    close(wolves.wolf[A], 0.4);
    close(side.wolf[A], 1 / 3);
    close(side.madman[A], 1 / 3);
  });

  it('12. 終わった盤面ではゲームが続いている前提を使わない', () => {
    const facts = [
      { kind: 'execute' as const, day: 1, target: A },
      { kind: 'phase' as const, day: 1, phase: 'ended' as const },
    ];
    const r = oracleInfer(boardOf(p4, facts), EMPTY_KNOWLEDGE, regulationOf({ werewolf: 1, villager: 3 }));
    expect(r.count).toBe(4);
    const running = oracleInfer(
      boardOf(p4, facts.slice(0, 1)),
      EMPTY_KNOWLEDGE,
      regulationOf({ werewolf: 1, villager: 3 }),
    );
    expect(running.count).toBe(3);
    close(running.wolf[A], 0);
  });

  it('13. 結果だけを言った人も、その役職を名乗ったものとして扱う', () => {
    const board = boardOf(p5, [{ kind: 'divine', day: 1, by: A, target: B, result: 'white' }]);
    const r = oracleInfer(board, EMPTY_KNOWLEDGE, regulationOf({ werewolf: 1, seer: 1, villager: 3 }));
    expect(Object.keys(r.claimTruth.seer)).toEqual([A]);
  });

  it('人数の上限と役職数の不一致は拒む', () => {
    const many = ids('1', '2', '3', '4', '5', '6', '7', '8', '9', '10');
    expect(() =>
      oracleInfer(boardOf(many, []), EMPTY_KNOWLEDGE, regulationOf({ werewolf: 2, villager: 8 })),
    ).toThrow();
    expect(() =>
      oracleInfer(boardOf(p4, []), EMPTY_KNOWLEDGE, regulationOf({ werewolf: 1, villager: 2 })),
    ).toThrow();
  });
});
