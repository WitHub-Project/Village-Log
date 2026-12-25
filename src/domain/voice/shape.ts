/**
 * 1つの声から、違う人の声を作る（UX-25。ADR 0038）。モデルの声は男女1つずつなので、キャラごとの違いはここで付ける。
 * 声の波を1周期ずつ切り出し、間隔を変えて並べ直す（TD-PSOLA）。長さは変わらず、息の音（子音）と無音はそのまま写す。
 */
export interface VoiceShape {
  /** 声の高さの倍率（1でそのまま、2で1オクターブ上）。 */
  readonly pitch: number;
  /** 抑揚の幅の倍率（1でそのまま、0で一本調子）。 */
  readonly range: number;
  /**
   * 声の響きの倍率。小さいほど体の大きい人の声、大きいほど小柄な人の声になる。
   * 再生の速さ（playbackRate）で変えるので、鳴らす側がこの倍率を掛ける。高さと長さが一緒に変わる分は、
   * 高さはここで、長さは読む速さ（speakingSpeed）で打ち消す。
   */
  readonly size: number;
  /** 声の明るさ（高い音の強さ。dB）。 */
  readonly tone: number;
}

/** 声の大きさをそろえる目安（二乗平均）と、大きさの上限。 */
const LOUDNESS = 0.11;
const PEAK = 0.98;
/** これより高い音を tone で強める・弱める（Hz）。 */
const TONE_FROM = 2200;

/** 高さを調べる間隔（秒）。 */
const HOP = 0.005;
/** 高さを調べるときに使う、粗くした波の1秒あたりの数。 */
const COARSE_RATE = 8000;
const F0_MIN = 65;
const F0_MAX = 700;
/** これより似ていれば、声が出ているとみなす。 */
const VOICED = 0.55;
/** 1周期ごとの高さの変え方の限り（外れた値で声が壊れないように）。 */
const RATIO_MIN = 0.5;
const RATIO_MAX = 2;

/** 声の高さ（Hz）を HOP ごとに調べる。声が出ていない所は 0。 */
export function trackPitch(audio: Float32Array, sampleRate: number): Float32Array {
  const step = Math.max(1, Math.floor(sampleRate / COARSE_RATE));
  const rate = sampleRate / step;
  const x = new Float32Array(Math.floor(audio.length / step));
  let peak = 0;
  for (let i = 0; i < x.length; i++) {
    let sum = 0;
    for (let k = 0; k < step; k++) sum += audio[i * step + k]!;
    x[i] = sum / step;
    peak = Math.max(peak, Math.abs(x[i]!));
  }
  const width = Math.round(rate * 0.03);
  const short = Math.floor(rate / F0_MAX);
  const long = Math.ceil(rate / F0_MIN);
  const quiet = width * (peak * 0.02) ** 2;
  const frames = Math.floor(audio.length / sampleRate / HOP);
  const f0 = new Float32Array(frames);
  const score = new Float32Array(long + 2);
  for (let n = 0; n < frames; n++) {
    // 窓と、ずらした窓を合わせた真ん中が、調べる時刻に来るようにする
    const from = Math.round(n * HOP * rate - (width + long / 2) / 2);
    if (from < 0 || from + width + long + 1 >= x.length) continue;
    let own = 0;
    for (let i = 0; i < width; i++) own += x[from + i]! ** 2;
    if (own <= quiet) continue;
    let best = 0;
    let other = 0;
    for (let i = 0; i < width; i++) other += x[from + short - 1 + i]! ** 2;
    for (let lag = short - 1; lag <= long + 1; lag++) {
      let dot = 0;
      for (let i = 0; i < width; i++) dot += x[from + i]! * x[from + lag + i]!;
      score[lag] = other > 0 ? dot / Math.sqrt(own * other) : 0;
      if (lag >= short && lag <= long) best = Math.max(best, score[lag]!);
      other += x[from + lag + width]! ** 2 - x[from + lag]! ** 2;
    }
    if (best < VOICED) continue;
    // 2周期・3周期の長さも同じくらい似るので、いちばん短い山を選ぶ
    for (let lag = short; lag <= long; lag++) {
      const [a, b, c] = [score[lag - 1]!, score[lag]!, score[lag + 1]!];
      if (b < best * 0.9 || b < a || b < c) continue;
      const bend = a - 2 * b + c;
      f0[n] = rate / (lag + (bend < 0 ? (a - c) / (2 * bend) : 0));
      break;
    }
  }
  return smooth(f0);
}

/** 前後2つずつとの真ん中の値にする（1つだけ外れた値を除く）。 */
function smooth(f0: Float32Array): Float32Array {
  return f0.map((v, i) => {
    if (v === 0) return 0;
    const near = [...f0.subarray(Math.max(0, i - 2), i + 3)].filter((x) => x > 0).sort((a, b) => a - b);
    return near.length < 3 ? 0 : near[near.length >> 1]!;
  });
}

/** 声が出ている所の高さの真ん中の値（なければ 0）。 */
export function medianPitch(f0: Float32Array): number {
  const on = f0.filter((v) => v > 0).sort();
  return on[on.length >> 1] ?? 0;
}

interface Mark {
  readonly at: number;
  /** 次の切り出しまでの長さ。 */
  readonly period: number;
  readonly f0: number;
}

/** 切り出す所。声の出ている所は1周期ごとに、波の形がそろう位置にする。 */
function marksOf(x: Float32Array, sampleRate: number, f0: Float32Array): Mark[] {
  const plain = Math.round(sampleRate * HOP);
  const marks: Mark[] = [];
  let at = 0;
  let wasVoiced = false;
  while (at < x.length) {
    const hz = f0[Math.min(f0.length - 1, Math.round(at / sampleRate / HOP))] ?? 0;
    const period = hz > 0 ? Math.round(sampleRate / hz) : plain;
    let next = at + period;
    if (hz > 0) {
      if (wasVoiced) next = align(x, at, period);
      else {
        // 声の始まり。1周期の中でいちばん大きい所に合わせる
        let top = at + 1;
        for (let i = at + 1; i <= at + period && i < x.length; i++)
          if (Math.abs(x[i]!) > Math.abs(x[top]!)) top = i;
        next = top;
      }
    }
    marks.push({ at, period: next - at, f0: hz });
    wasVoiced = hz > 0;
    at = next;
  }
  return marks;
}

/** 1周期先のあたりで、いまの所の波の形にいちばん似た位置。 */
function align(x: Float32Array, at: number, period: number): number {
  const half = period >> 1;
  const reach = Math.max(1, Math.round(period * 0.15));
  let best = at + period;
  let bestScore = -Infinity;
  for (let to = at + period - reach; to <= at + period + reach; to++) {
    let dot = 0;
    let power = 1e-9;
    for (let i = -half; i <= half; i += 2) {
      const b = x[to + i] ?? 0;
      dot += (x[at + i] ?? 0) * b;
      power += b * b;
    }
    const score = dot / Math.sqrt(power);
    if (score > bestScore) {
      bestScore = score;
      best = to;
    }
  }
  return best;
}

/** 声を作り変える。鳴らすときに `shape.size` を再生の速さに掛ける。 */
export function shapeVoice(
  audio: Float32Array,
  sampleRate: number,
  shape: VoiceShape,
): Float32Array<ArrayBuffer> {
  const out = repitch(audio, sampleRate, shape.pitch / shape.size, shape.range);
  // 鳴らすときに size 倍になるので、その分だけ境をずらす
  if (shape.tone !== 0) shelve(out, sampleRate, TONE_FROM / shape.size, shape.tone);
  level(out);
  return out;
}

/** 声の高さと抑揚を変えた写し。声の出ている所がなければ、同じ中身。 */
function repitch(
  audio: Float32Array,
  sampleRate: number,
  pitch: number,
  range: number,
): Float32Array<ArrayBuffer> {
  if (pitch === 1 && range === 1) return Float32Array.from(audio);
  const f0 = trackPitch(audio, sampleRate);
  const middle = medianPitch(f0);
  if (middle === 0) return Float32Array.from(audio);
  const marks = marksOf(audio, sampleRate, f0);
  const out = new Float32Array(audio.length);
  const weight = new Float32Array(audio.length);
  let near = 0;
  for (let t = 0; t < audio.length;) {
    while (near + 1 < marks.length && Math.abs(marks[near + 1]!.at - t) <= Math.abs(marks[near]!.at - t))
      near++;
    const m = marks[near]!;
    const before = marks[near - 1]?.period ?? m.period;
    const center = Math.round(t);
    for (let i = -before + 1; i < m.period; i++) {
      const to = center + i;
      if (to < 0 || to >= out.length) continue;
      const w = 0.5 + 0.5 * Math.cos((Math.PI * i) / (i < 0 ? before : m.period));
      out[to]! += w * (audio[m.at + i] ?? 0);
      weight[to]! += w;
    }
    const ratio = m.f0 > 0 ? clamp(pitch * (m.f0 / middle) ** (range - 1), RATIO_MIN, RATIO_MAX) : 1;
    t += m.period / ratio;
  }
  // 間を詰めた所は重なりが増えて大きくなるので、重なりで割る
  for (let i = 0; i < out.length; i++) if (weight[i]! > 1) out[i]! /= weight[i]!;
  return out;
}

/** 高い音だけを db だけ強める（弱める）。RBJ の high shelf。 */
function shelve(x: Float32Array, sampleRate: number, from: number, db: number): void {
  const a = 10 ** (db / 40);
  const w = (2 * Math.PI * from) / sampleRate;
  const cos = Math.cos(w);
  const slope = 2 * Math.sqrt(a) * (Math.sin(w) / Math.SQRT2);
  const a0 = a + 1 - (a - 1) * cos + slope;
  const b0 = (a * (a + 1 + (a - 1) * cos + slope)) / a0;
  const b1 = (-2 * a * (a - 1 + (a + 1) * cos)) / a0;
  const b2 = (a * (a + 1 + (a - 1) * cos - slope)) / a0;
  const a1 = (2 * (a - 1 - (a + 1) * cos)) / a0;
  const a2 = (a + 1 - (a - 1) * cos - slope) / a0;
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  for (let i = 0; i < x.length; i++) {
    const v = x[i]!;
    const y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    [x2, x1, y2, y1] = [x1, v, y1, y];
    x[i] = y;
  }
}

/** 誰の声も同じくらいの大きさにする。 */
function level(x: Float32Array): void {
  let power = 0;
  let peak = 0;
  for (const v of x) {
    power += v * v;
    peak = Math.max(peak, Math.abs(v));
  }
  if (peak === 0) return;
  const gain = Math.min(LOUDNESS / Math.sqrt(power / x.length), PEAK / peak);
  for (let i = 0; i < x.length; i++) x[i]! *= gain;
}

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
