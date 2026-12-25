import { describe, expect, it } from 'vitest';
import { finishVoice, type VoiceShape } from './shape';

const RATE = 24000;
const SAME: VoiceShape = { size: 1, tone: 0 };
const wave = (hz: number, size: number) =>
  Float32Array.from({ length: RATE / 2 }, (_, i) => size * Math.sin((2 * Math.PI * hz * i) / RATE));
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
/** 高い音の割合（隣との差の大きさで見る）。 */
const brightness = (x: Float32Array) => rms(x.map((v, i) => v - (x[i - 1] ?? 0))) / rms(x);
const finished = (x: Float32Array, shape: VoiceShape) => {
  const y = Float32Array.from(x);
  finishVoice(y, RATE, shape);
  return y;
};

describe('声の仕上げ（UX-25・UX-26）', () => {
  // 低い声に、高い音（4kHz）を混ぜる
  const high = wave(4000, 0.05);
  const voice = wave(200, 0.2).map((v, i) => v + high[i]!);

  it('明るさを変える', () => {
    const [dark, same, bright] = [-6, 0, 6].map((tone) => brightness(finished(voice, { ...SAME, tone })));
    expect(dark!).toBeLessThan(same! * 0.8);
    expect(bright!).toBeGreaterThan(same! * 1.2);
  });

  it('大きさをそろえる。尖った音は割れないところまでにする', () => {
    const loud = rms(finished(voice, SAME));
    expect(
      rms(
        finished(
          voice.map((v) => v / 10),
          SAME,
        ),
      ),
    ).toBeCloseTo(loud, 3);
    const spiky = new Float32Array(RATE);
    spiky[100] = 0.5;
    expect(Math.max(...finished(spiky, SAME))).toBeLessThanOrEqual(0.981);
  });

  it('無音と空でも壊れない', () => {
    const shape = { size: 0.9, tone: 3 };
    expect(finished(new Float32Array(0), shape)).toHaveLength(0);
    expect(finished(new Float32Array(500), shape).every((v) => v === 0)).toBe(true);
  });
});
