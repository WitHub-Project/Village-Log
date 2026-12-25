/**
 * 声のモデルの中の「誰の声か」を書き換えて、別の人の声にする（UX-28。ADR 0040）。
 * chibi-tts は、話す人の個性を192個の数で持ち、その数から声の響きと息の音を作る。どちらも圧縮されずに
 * ファイル（GGUF）に入っているので、読み込む前に写しを書き換える。文字の読み方や抑揚の作り方には触らない。
 */
export interface SpeakerTraits {
  /** 男の声（0）と女の声（1）の混ぜ具合。0より小さい・1より大きいと、男らしさ・女らしさを強める。 */
  readonly blend: number;
  /** 息の混じり方（0でそのまま、大きいほど息が多く、小さいほど澄む）。1.5 を超えると聞き取りにくい。 */
  readonly breath: number;
  /** 口の中の響きの強さ（1でそのまま、大きいほどはっきり、小さいほどこもる）。 */
  readonly clarity: number;
  /** 声のざらつき（1.2 が元の男の声、0 が元の女の声）。 */
  readonly rough: number;
  /** その人だけの癖。違う数なら違う癖になる（同じ数ならいつも同じ）。 */
  readonly quirk: number;
}

/** 個性の数の数。 */
const SIZE = 192;
/** 癖の大きさ。大きくするほど別の人になるが、12 を超えると言葉が崩れ始める。 */
const QUIRK = 8;
/** 響きを表す数のうち、口の形による分（0 は大きさなので触らない）。 */
const RESONANCES = 79;

interface Place {
  readonly at: number;
  /** 32ビットの小数の数。 */
  readonly count: number;
}

/** GGUF の中の、名前の付いた数の並びと、設定の値の場所。 */
export function placesOf(file: Uint8Array): ReadonlyMap<string, Place> {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const text = new TextDecoder();
  if (text.decode(file.subarray(0, 4)) !== 'GGUF') throw new Error('声のモデルの形が違う');
  let at = 8;
  const u32 = () => view.getUint32((at += 4) - 4, true);
  const u64 = () => Number(view.getBigUint64((at += 8) - 8, true));
  const string = () => {
    const n = u64();
    return text.decode(file.subarray(at, (at += n)));
  };
  /** 値の種類ごとの大きさ（8 は文字、9 は並び）。 */
  const bytes = [1, 1, 2, 2, 4, 4, 4, 1, 0, 0, 8, 8, 8];
  const places = new Map<string, Place>();
  const skip = (type: number, key: string) => {
    if (type === 8) string();
    else if (type === 9) {
      const of = u32();
      const n = u64();
      if (of === 6) places.set(key, { at, count: n });
      for (let i = 0; i < n; i++) skip(of, '');
    } else at += bytes[type]!;
  };
  const tensors = u64();
  const values = u64();
  for (let i = 0; i < values; i++) {
    const key = string();
    skip(u32(), key);
  }
  const found: { name: string; count: number; type: number; offset: number }[] = [];
  for (let i = 0; i < tensors; i++) {
    const name = string();
    let count = 1;
    for (let n = u32(); n > 0; n--) count *= u64();
    found.push({ name, count, type: u32(), offset: u64() });
  }
  const base = Math.ceil(at / 32) * 32;
  // 0 は圧縮していない小数
  for (const t of found) if (t.type === 0) places.set(t.name, { at: base + t.offset, count: t.count });
  return places;
}

/** 個性を書き換えた写し。モデルの1人目の声が、その人の声になる。 */
export function withSpeaker(file: Uint8Array, traits: SpeakerTraits): Uint8Array<ArrayBuffer> {
  const out = Uint8Array.from(file);
  const places = placesOf(file);
  const view = new DataView(out.buffer);
  const edit = (name: string, count: number, change: (i: number, read: (i: number) => number) => number) => {
    const p = places.get(name);
    if (p?.count !== count) throw new Error(`声のモデルに ${name} がない`);
    const old = Float32Array.from({ length: count }, (_, i) => view.getFloat32(p.at + i * 4, true));
    for (let i = 0; i < count; i++)
      view.setFloat32(
        p.at + i * 4,
        change(i, (k) => old[k]!),
        true,
      );
  };
  const mix = (a: number) => (i: number, read: (i: number) => number) =>
    i < SIZE ? read(i) * (1 - a) + read(SIZE + i) * a : read(i);
  const quirk = quirkOf(traits.quirk);
  const voice = mix(traits.blend);
  // 話し方の個性は、2人の間に収める（はみ出すと言葉が崩れる）
  edit('voices.weight', SIZE * 2, mix(Math.min(1, Math.max(0, traits.blend))));
  edit('frame_voices.weight', SIZE * 2, (i, read) => voice(i, read) + (quirk[i] ?? 0));
  edit('vocoder.noise.bias', 36, (i, read) => read(i) + (i === 0 ? traits.breath : 0));
  const resonance = (row: number) => (row > 0 && row <= RESONANCES ? traits.clarity : 1);
  edit('vocoder.harmonic.bias', 98, (i, read) => read(i) * resonance(i));
  edit('vocoder.harmonic.weight', SIZE * 98, (i, read) => read(i) * resonance(Math.floor(i / SIZE)));
  edit('chibi-tts.phase_noise', 2, (i, read) => (i === 0 ? traits.rough : read(i)));
  return out;
}

/** 癖の向き（長さは QUIRK）。0 なら癖なし。 */
function quirkOf(seed: number): Float32Array {
  const v = new Float32Array(SIZE);
  if (seed === 0) return v;
  let state = (Math.imul(seed, 0x9e3779b1) >>> 0) % 2147483646;
  const next = () => (state = ((state + 1) * 48271) % 2147483647) / 2147483647;
  let power = 0;
  for (let i = 0; i < SIZE; i++) {
    // 一様な数を足し合わせて、0 のまわりに多い数にする
    v[i] = next() + next() + next() + next() - 2;
    power += v[i]! ** 2;
  }
  return v.map((x) => (x * QUIRK) / Math.sqrt(power));
}

/** その人の声の、モデルのままの高さ（Hz）。混ぜ具合で、男の声と女の声の間を同じ比で動く。 */
export const naturalPitch = (blend: number): number => 175 * (440 / 175) ** blend;
