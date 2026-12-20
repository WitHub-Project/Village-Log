import { uniformFloat64 } from 'pure-rand/distribution/uniformFloat64';
import { uniformInt } from 'pure-rand/distribution/uniformInt';
import { xoroshiro128plus } from 'pure-rand/generator/xoroshiro128plus';
import type { Rng } from '@domain/gm/rng';

/**
 * 乱数の実装（GM-01）。pure-rand 8.4.2 の xoroshiro128+（版は完全に固定。変えるとソロの再現が崩れる）。
 * ゴールデン値テスト（rng.test.ts）が、版の更新で列が変わったことを知らせる。
 */
export function createRng(seed: number): Rng {
  const g = xoroshiro128plus(seed | 0);
  return {
    nextUint32: () => g.next() >>> 0,
    int: (min, max) => uniformInt(g, min, max),
    float: () => uniformFloat64(g),
  };
}

/** 新しいゲームのシード（端末の暗号用の乱数から。32bit）。 */
export function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}
