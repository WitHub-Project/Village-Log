/**
 * pure-rand 8.4.2 の xoroshiro128+・uniformInt・uniformFloat64 と同じ列を出す写し（CPU-17）。
 * npm から取ってこられない場所で自動対戦を回すためだけに使う。アプリは pure-rand を使う。
 * 同じ列になることは xoroshiro.test.ts が本物と比べて確かめる。
 */
export class Xoroshiro128Plus {
  private s01: number;
  private s00: number;
  private s11: number;
  private s10: number;

  constructor(s01: number, s00: number, s11: number, s10: number) {
    this.s01 = s01;
    this.s00 = s00;
    this.s11 = s11;
    this.s10 = s10;
  }

  next(): number {
    const out = (this.s00 + this.s10) | 0;
    const a0 = this.s10 ^ this.s00;
    const a1 = this.s11 ^ this.s01;
    const { s00, s01 } = this;
    this.s00 = (s00 << 24) ^ (s01 >>> 8) ^ a0 ^ (a0 << 16);
    this.s01 = (s01 << 24) ^ (s00 >>> 8) ^ a1 ^ ((a1 << 16) | (a0 >>> 16));
    this.s10 = (a1 << 5) ^ (a0 >>> 27);
    this.s11 = (a0 << 5) ^ (a1 >>> 27);
    return out;
  }
}

export function xoroshiro128plus(seed: number): Xoroshiro128Plus {
  return new Xoroshiro128Plus(-1, ~seed, seed | 0, 0);
}

export function uniformInt(g: { next(): number }, min: number, max: number): number {
  const size = max - min + 1;
  const limit = size > 2 ? Math.floor(0x1_0000_0000 / size) * size : 0x1_0000_0000;
  let drawn = g.next() + 0x8000_0000;
  while (drawn >= limit) drawn = g.next() + 0x8000_0000;
  return (drawn % size) + min;
}

export function uniformFloat64(g: { next(): number }): number {
  const high = uniformInt(g, 0, (1 << 26) - 1);
  const low = uniformInt(g, 0, (1 << 27) - 1);
  return (high * 2 ** 27 + low) * 2 ** -53;
}
