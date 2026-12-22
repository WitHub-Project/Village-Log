import { uniformFloat64 } from 'pure-rand/distribution/uniformFloat64';
import { uniformInt } from 'pure-rand/distribution/uniformInt';
import { xoroshiro128plus } from 'pure-rand/generator/xoroshiro128plus';
import { describe, expect, it } from 'vitest';
import * as offline from './xoroshiro';

describe('オフラインの乱数の写し（CPU-17）', () => {
  it('pure-rand と同じ列を出す（シードを変えても、範囲を変えても）', () => {
    for (const seed of [0, 1, 7, 12345, -1, 2 ** 31 - 1, -(2 ** 31)]) {
      const real = xoroshiro128plus(seed);
      const copy = offline.xoroshiro128plus(seed);
      for (let i = 0; i < 300; i++) {
        expect(copy.next()).toBe(real.next());
        expect(offline.uniformInt(copy, 0, i)).toBe(uniformInt(real, 0, i));
        expect(offline.uniformInt(copy, -5, i * 1000)).toBe(uniformInt(real, -5, i * 1000));
        expect(offline.uniformFloat64(copy)).toBe(uniformFloat64(real));
      }
    }
  });
});
