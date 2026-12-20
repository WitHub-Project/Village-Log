import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import golden from './rng.golden.json';
import { createRng, randomSeed } from './rng';

describe('createRng（pure-rand の xoroshiro128+）', () => {
  it('ゴールデン値: 決まったシードの最初の100値が変わらない（変わったら pure-rand の版を疑う）', () => {
    const r = createRng(golden.seed);
    expect(Array.from({ length: 100 }, () => r.nextUint32())).toEqual(golden.nextUint32);
    const g = createRng(golden.seed);
    expect(Array.from({ length: 100 }, () => g.int(1, 6))).toEqual(golden.int1to6);
  });
  it('同じシードなら同じ列、違うシードなら違う列', () => {
    const a = createRng(1);
    const b = createRng(1);
    const c = createRng(2);
    const xs = Array.from({ length: 20 }, () => a.nextUint32());
    expect(Array.from({ length: 20 }, () => b.nextUint32())).toEqual(xs);
    expect(Array.from({ length: 20 }, () => c.nextUint32())).not.toEqual(xs);
  });
  it('範囲を守る', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 0xffffffff }),
        fc.integer({ min: -50, max: 50 }),
        fc.nat(100),
        (seed, min, span) => {
          const r = createRng(seed);
          for (let i = 0; i < 20; i++) {
            const v = r.int(min, min + span);
            expect(v).toBeGreaterThanOrEqual(min);
            expect(v).toBeLessThanOrEqual(min + span);
            const f = r.float();
            expect(f).toBeGreaterThanOrEqual(0);
            expect(f).toBeLessThan(1);
            const u = r.nextUint32();
            expect(Number.isInteger(u) && u >= 0 && u < 2 ** 32).toBe(true);
          }
        },
      ),
    );
  });
  it('おおむね一様（サイコロ6,000回で各目が800〜1,200回）', () => {
    const r = createRng(7);
    const counts = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 6000; i++) counts[r.int(1, 6) - 1]!++;
    for (const c of counts) expect(c).toBeGreaterThan(800);
    for (const c of counts) expect(c).toBeLessThan(1200);
  });
  it('randomSeed は 32bit の非負整数', () => {
    const s = randomSeed();
    expect(Number.isInteger(s) && s >= 0 && s <= 0xffffffff).toBe(true);
  });
});
