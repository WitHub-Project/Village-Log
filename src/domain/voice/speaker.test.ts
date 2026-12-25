import { describe, expect, it } from 'vitest';
import { naturalPitch, placesOf, withSpeaker, type SpeakerTraits } from './speaker';

const SAME: SpeakerTraits = { blend: 0, breath: 0, clarity: 1, rough: 1.5, quirk: 0 };

/** 声のモデルと同じ形の、小さなファイル。 */
function model(leave?: string): Uint8Array {
  const bytes: number[] = [];
  const u32 = (v: number) => bytes.push(...new Uint8Array(Uint32Array.of(v).buffer));
  const u64 = (v: number) => (u32(v), u32(0));
  const f32 = (v: number) => bytes.push(...new Uint8Array(Float32Array.of(v).buffer));
  const text = (s: string) => {
    const b = new TextEncoder().encode(s);
    u64(b.length);
    bytes.push(...b);
  };
  const tensors = [
    { name: 'voices.weight', dims: [192, 2], of: (i: number) => (i < 192 ? 1 : 3) },
    { name: 'frame_voices.weight', dims: [192, 2], of: (i: number) => (i < 192 ? 2 : 6) },
    { name: 'vocoder.noise.bias', dims: [36], of: () => -1 },
    { name: 'vocoder.harmonic.bias', dims: [98], of: () => 0.5 },
    { name: 'vocoder.harmonic.weight', dims: [192, 98], of: () => 0.25 },
  ].filter((t) => t.name !== leave);
  bytes.push(...new TextEncoder().encode('GGUF'));
  u32(3);
  u64(tensors.length + 1);
  u64(4);
  text('general.name');
  u32(8);
  text('chibi-tts-small');
  text('chibi-tts.voices');
  u32(9);
  u32(8);
  u64(2);
  text('yamato');
  text('mio');
  text('chibi-tts.phase_noise');
  u32(9);
  u32(6);
  u64(2);
  f32(1.5);
  f32(0);
  text('chibi-tts.input.whole');
  u32(7);
  bytes.push(1);
  let offset = 0;
  const count = (t: { dims: number[] }) => t.dims.reduce((a, b) => a * b, 1);
  for (const t of tensors) {
    text(t.name);
    u32(t.dims.length);
    t.dims.forEach(u64);
    u32(0);
    u64(offset);
    offset += count(t) * 4;
  }
  // 圧縮した並びは、書き換えられる場所に入れない
  text('tokens.weight');
  u32(1);
  u64(8);
  u32(3);
  u64(offset);
  while (bytes.length % 32) bytes.push(0);
  for (const t of tensors) for (let i = 0; i < count(t); i++) f32(t.of(i));
  return Uint8Array.from(bytes);
}
const read = (file: Uint8Array, name: string) => {
  const p = placesOf(file).get(name)!;
  return new Float32Array(file.slice(p.at, p.at + p.count * 4).buffer);
};
const first = (file: Uint8Array, name: string) => read(file, name).subarray(0, 192);

describe('声の持ち主を変える（UX-28）', () => {
  it('何も変えなければ同じ中身。元のファイルには手を付けない', () => {
    const file = model();
    const before = file.slice();
    expect(withSpeaker(file, SAME)).toEqual(file);
    withSpeaker(file, { blend: 0.5, breath: 1, clarity: 1.2, rough: 3, quirk: 4 });
    expect(file).toEqual(before);
    expect(placesOf(file).has('tokens.weight')).toBe(false);
  });

  it('男の声と女の声を混ぜる。強めるときも、話し方の個性は2人の間に収める', () => {
    const half = withSpeaker(model(), { ...SAME, blend: 0.5 });
    expect(first(half, 'voices.weight').every((v) => v === 2)).toBe(true);
    expect(first(half, 'frame_voices.weight').every((v) => v === 4)).toBe(true);
    const over = withSpeaker(model(), { ...SAME, blend: 1.5 });
    expect(first(over, 'voices.weight').every((v) => v === 3)).toBe(true);
    expect(first(over, 'frame_voices.weight').every((v) => v === 8)).toBe(true);
  });

  it('息・響き・ざらつきは、それぞれの数だけを変える', () => {
    const out = withSpeaker(model(), { ...SAME, breath: 0.75, clarity: 2, rough: 3 });
    expect([...read(out, 'vocoder.noise.bias').subarray(0, 3)]).toEqual([-0.25, -1, -1]);
    // 大きさ（0番）と、口の形のほか（80番から）は変えない
    const bias = read(out, 'vocoder.harmonic.bias');
    expect([bias[0], bias[1], bias[79], bias[80], bias[97]]).toEqual([0.5, 1, 1, 0.5, 0.5]);
    const weight = read(out, 'vocoder.harmonic.weight');
    expect([weight[0], weight[192], weight[80 * 192 - 1], weight[80 * 192]]).toEqual([0.25, 0.5, 0.5, 0.25]);
    expect([...read(out, 'chibi-tts.phase_noise')]).toEqual([3, 0]);
  });

  it('癖は人ごとに違い、大きさはそろっていて、いつも同じ', () => {
    const of = (quirk: number) =>
      first(withSpeaker(model(), { ...SAME, quirk }), 'frame_voices.weight').map((v) => v - 2);
    const [a, b] = [of(1), of(2)];
    expect(of(1)).toEqual(a);
    for (const v of [a, b]) expect(Math.hypot(...v)).toBeCloseTo(8, 3);
    const same = a.reduce((s, v, i) => s + v * b[i]!, 0) / 64;
    expect(Math.abs(same)).toBeLessThan(0.3);
  });

  it('形の違うファイルは、声にせず失敗にする', () => {
    expect(() => withSpeaker(new Uint8Array(100), SAME)).toThrow('形が違う');
    expect(() => withSpeaker(model('vocoder.noise.bias'), SAME)).toThrow('vocoder.noise.bias');
  });

  it('混ぜ具合から、モデルのままの高さが分かる', () => {
    expect(naturalPitch(0)).toBe(175);
    expect(naturalPitch(1)).toBeCloseTo(440);
    expect(naturalPitch(0.5)).toBeCloseTo(277.5, 0);
  });
});
