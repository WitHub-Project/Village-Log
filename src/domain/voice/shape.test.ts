import { describe, expect, it } from 'vitest';
import { medianPitch, shapeVoice, trackPitch, type VoiceShape } from './shape';

const RATE = 24000;
const SAME: VoiceShape = { pitch: 1, range: 1, size: 1, tone: 0 };

/** 声に似せた波（1周期ごとの鋭い山と、その響き）。hz は時刻（秒）ごとの高さで、0 なら無音。 */
function voice(seconds: number, hz: (t: number) => number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.round(seconds * RATE));
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const f = hz(i / RATE);
    if (f === 0) continue;
    phase = (phase + f / RATE) % 1;
    const t = phase / f;
    out[i] = 0.5 * Math.exp(-t * 500) * Math.sin(2 * Math.PI * 700 * t);
  }
  return out;
}
const steady = (hz: number) => voice(0.6, (t) => (t > 0.1 && t < 0.5 ? hz : 0));
const pitchOf = (x: Float32Array) => medianPitch(trackPitch(x, RATE));
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
/** 高い音の割合（隣との差の大きさで見る）。 */
const brightness = (x: Float32Array) => rms(x.map((v, i) => v - (x[i - 1] ?? 0))) / rms(x);

describe('声の作り変え（UX-25）', () => {
  it('声の高さを調べる。無音は 0', () => {
    for (const hz of [100, 200, 450]) expect(pitchOf(steady(hz)) / hz).toBeCloseTo(1, 1);
    const f0 = trackPitch(steady(200), RATE);
    expect(f0[4]).toBe(0);
    expect(pitchOf(new Float32Array(RATE))).toBe(0);
  });

  it('高さの倍率のとおりに変え、長さは変えない', () => {
    for (const [hz, pitch] of [
      [200, 0.6],
      [200, 1.25],
      [450, 0.7],
    ] as const) {
      const x = steady(hz);
      const y = shapeVoice(x, RATE, { ...SAME, pitch });
      expect(y).toHaveLength(x.length);
      expect(pitchOf(y) / (hz * pitch)).toBeGreaterThan(0.95);
      expect(pitchOf(y) / (hz * pitch)).toBeLessThan(1.05);
    }
  });

  it('響きの倍率は、鳴らす速さで変わる分だけ高さを打ち消しておく', () => {
    const size = 0.85;
    const y = shapeVoice(steady(200), RATE, { ...SAME, pitch: 0.7, size });
    expect((pitchOf(y) * size) / 140).toBeCloseTo(1, 1);
  });

  it('抑揚の幅を広げる・狭める', () => {
    const x = voice(0.9, (t) => 200 * 2 ** (0.3 * Math.sin(2 * Math.PI * 2 * t)));
    const width = (range: number) => {
      const on = trackPitch(shapeVoice(x, RATE, { ...SAME, range }), RATE).filter((v) => v > 0);
      return Math.log2(Math.max(...on) / Math.min(...on));
    };
    expect(width(0.5)).toBeLessThan(width(1) * 0.75);
    expect(width(1.4)).toBeGreaterThan(width(1) * 1.15);
  });

  it('明るさを変え、大きさはそろえる。元の波には手を付けない', () => {
    // 低い声に、高い音（4kHz）を混ぜる
    const x = steady(200).map((v, i) => v + 0.05 * Math.sin((2 * Math.PI * 4000 * i) / RATE));
    const before = Float32Array.from(x);
    const dark = shapeVoice(x, RATE, { ...SAME, tone: -6 });
    const bright = shapeVoice(x, RATE, { ...SAME, tone: 6 });
    expect(brightness(bright)).toBeGreaterThan(brightness(dark) * 1.2);
    expect(
      rms(
        shapeVoice(
          x.map((v) => v / 10),
          RATE,
          SAME,
        ),
      ),
    ).toBeCloseTo(rms(shapeVoice(x, RATE, SAME)), 3);
    for (const y of [dark, bright]) expect(Math.max(...y.map(Math.abs))).toBeLessThanOrEqual(0.981);
    expect(x).toEqual(before);
  });

  it('無音・空・声の出ていない音でも壊れない', () => {
    const shape = { pitch: 0.6, range: 1.2, size: 0.9, tone: 3 };
    expect(shapeVoice(new Float32Array(0), RATE, shape)).toHaveLength(0);
    expect(shapeVoice(new Float32Array(500), RATE, shape).every((v) => v === 0)).toBe(true);
    let seed = 1;
    const noise = new Float32Array(RATE / 2).map(
      () => ((seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5) * 0.2,
    );
    expect(shapeVoice(noise, RATE, shape).every(Number.isFinite)).toBe(true);
  });
});
