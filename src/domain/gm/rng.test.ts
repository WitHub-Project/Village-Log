import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { testRng } from '../test-support/rng';
import golden from './rng.golden.json';
import { chance, derive, pick, RNG_PURPOSES, shuffle, weightedIndex } from './rng';

describe('derive（系列の派生）', () => {
  it('ゴールデン値が変わらない（変わるとソロの記録が再現できなくなる）', () => {
    for (const p of RNG_PURPOSES)
      expect([derive(0, p), derive(42, p), derive(42, p, 'A', 1, 2), derive(0xffffffff, p, 'B')]).toEqual(
        golden[p],
      );
  });
  it('32bit の非負整数を返し、用途とキーで値が変わる', () => {
    const vs = new Set<number>();
    for (const p of RNG_PURPOSES) for (const k of ['A', 'B', 1, 2]) vs.add(derive(123, p, k));
    expect(vs.size).toBe(RNG_PURPOSES.length * 4);
    for (const v of vs) expect(Number.isInteger(v) && v >= 0 && v <= 0xffffffff).toBe(true);
  });
  it('キーの区切りを区別する（"ab","c" と "a","bc"、"1" と 1）', () => {
    expect(derive(1, 'cpu', 'ab', 'c')).not.toBe(derive(1, 'cpu', 'a', 'bc'));
    expect(derive(1, 'cpu', '1')).not.toBe(derive(1, 'cpu', 1));
    expect(derive(1, 'cpu')).not.toBe(derive(1, 'cpu', ''));
  });
  it('32bit の非負整数でないシードは拒む', () => {
    expect(() => derive(-1, 'deal')).toThrow();
    expect(() => derive(2 ** 32, 'deal')).toThrow();
    expect(() => derive(1.5, 'deal')).toThrow();
  });
});

describe('乱数の補助', () => {
  it('shuffle は並べ替えで、元の配列を変えない', async () => {
    await fc.assert(
      fc.property(fc.nat(), fc.array(fc.integer(), { maxLength: 20 }), (seed, xs) => {
        const copy = [...xs];
        const out = shuffle(testRng(seed), xs);
        expect(xs).toEqual(copy);
        expect([...out].sort((a, b) => a - b)).toEqual([...xs].sort((a, b) => a - b));
      }),
    );
  });
  it('同じ乱数なら同じ並び', () => {
    expect(shuffle(testRng(5), [1, 2, 3, 4, 5, 6])).toEqual(shuffle(testRng(5), [1, 2, 3, 4, 5, 6]));
  });
  it('pick は要素のどれかで、空なら失敗', () => {
    expect(['a', 'b', 'c']).toContain(pick(testRng(1), ['a', 'b', 'c']));
    expect(() => pick(testRng(1), [])).toThrow();
  });
  it('chance の端', () => {
    const r = testRng(3);
    expect(chance(r, 0)).toBe(false);
    expect(chance(r, 1)).toBe(true);
    let hits = 0;
    for (let i = 0; i < 2000; i++) if (chance(r, 0.25)) hits++;
    expect(hits).toBeGreaterThan(400);
    expect(hits).toBeLessThan(600);
  });
  it('weightedIndex は重みに比例し、重み0は選ばない', () => {
    const r = testRng(9);
    const counts = [0, 0, 0];
    for (let i = 0; i < 3000; i++) counts[weightedIndex(r, [1, 0, 2])]!++;
    expect(counts[1]).toBe(0);
    expect(counts[2]! / counts[0]!).toBeGreaterThan(1.6);
    expect(counts[2]! / counts[0]!).toBeLessThan(2.5);
    expect([0, 1]).toContain(weightedIndex(r, [0, 0]));
    expect(() => weightedIndex(r, [])).toThrow();
  });
});
