import type { Rng } from '../gm/rng';

/** domain のテスト用の乱数（splitmix32）。本番は app/shared/rng.ts を使う。 */
export function testRng(seed: number): Rng {
  let state = seed >>> 0;
  const nextUint32 = (): number => {
    state = (state + 0x9e3779b9) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
    return (z ^ (z >>> 16)) >>> 0;
  };
  return {
    nextUint32,
    float: () => nextUint32() / 2 ** 32,
    int: (min, max) => min + Math.floor((nextUint32() / 2 ** 32) * (max - min + 1)),
  };
}
