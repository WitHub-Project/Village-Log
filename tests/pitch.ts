/** 声の高さを調べる（テスト用）。CPU の声が狙った高さになっているかを確かめるのに使う（UX-25）。 */

/** 高さを調べる間隔（秒）。 */
const HOP = 0.005;
/** 高さを調べるときに使う、粗くした波の1秒あたりの数。 */
const COARSE_RATE = 8000;
const F0_MIN = 65;
const F0_MAX = 700;
/** これより似ていれば、声が出ているとみなす。 */
const VOICED = 0.55;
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
