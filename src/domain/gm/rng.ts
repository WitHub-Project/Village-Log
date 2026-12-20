import { invariant } from '../shared/assert';

/**
 * 乱数のポート（GM-01。仕様 6.4・10）。domain は Math.random を使わず、この形の乱数を引数で受け取る。
 * 実装は app/shared/rng.ts（pure-rand の xoroshiro128+）。同じシードなら同じ列になる。
 */
export interface Rng {
  /** 0 以上 2^32 未満の整数。 */
  nextUint32(): number;
  /** min 以上 max 以下の整数（一様）。 */
  int(min: number, max: number): number;
  /** 0 以上 1 未満の実数。 */
  float(): number;
}

/** シードから乱数を作る関数（app が渡す）。 */
export type RngFactory = (seed: number) => Rng;

/** 系列の用途（仕様 10: 配役・CPU ごとの判断・同点の決着などを別の系列にして、片方の変更が他方の結果を変えないようにする）。 */
export const RNG_PURPOSES = ['deal', 'night0', 'cpu', 'talk', 'vote', 'night', 'tie', 'speech'] as const;
export type RngPurpose = (typeof RNG_PURPOSES)[number];

/** 32bit の混ぜ合わせ（MurmurHash3 の fmix32）。 */
function fmix32(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

function mixString(h: number, s: string): number {
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // 区切り（"ab"+"c" と "a"+"bc" を区別する）
  h ^= 0xff;
  return Math.imul(h, 0x01000193) >>> 0;
}

/**
 * 親のシードと用途とキーから、子のシードを決める（`derive(seed, 'cpu', playerId, day, round)` など）。
 * 純粋な関数で、どの実行環境でも同じ値になる。
 */
export function derive(seed: number, purpose: RngPurpose, ...keys: readonly (string | number)[]): number {
  invariant(
    Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff,
    `シードは 32bit の非負整数（${seed}）`,
  );
  let h = fmix32(seed ^ 0x9e3779b9);
  h = mixString(h, purpose);
  for (const k of keys) h = mixString(h, typeof k === 'number' ? `#${k}` : k);
  return fmix32(h);
}

/** 配列から1つ選ぶ。 */
export function pick<T>(rng: Rng, items: readonly T[]): T {
  invariant(items.length > 0, '空の配列からは選べない');
  return items[rng.int(0, items.length - 1)]!;
}

/** 並べ替えた新しい配列（Fisher–Yates）。 */
export function shuffle<T>(rng: Rng, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** 確率 p で true。 */
export function chance(rng: Rng, p: number): boolean {
  if (p <= 0) return false;
  if (p >= 1) return true;
  return rng.float() < p;
}

/** 重みに比例して添字を選ぶ。重みがすべて0以下なら一様に選ぶ。 */
export function weightedIndex(rng: Rng, weights: readonly number[]): number {
  invariant(weights.length > 0, '重みが空');
  const total = weights.reduce((s, w) => s + Math.max(0, w), 0);
  if (!(total > 0)) return rng.int(0, weights.length - 1);
  let x = rng.float() * total;
  for (const [i, w] of weights.entries()) {
    x -= Math.max(0, w);
    if (x < 0) return i;
  }
  return weights.length - 1;
}
