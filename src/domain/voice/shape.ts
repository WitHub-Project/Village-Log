/**
 * モデルが作った声の仕上げ（UX-25・UX-26。ADR 0038・0039）。明るさを変え、誰の声も同じくらいの大きさにする。
 * 高さと抑揚はモデルに作らせる。出来上がった波を切り貼りして変えると、声が途切れて機械のように聞こえる。
 */
export interface VoiceShape {
  /**
   * 声の響きの倍率。小さいほど体の大きい人の声、大きいほど小柄な人の声になる。
   * 再生の速さ（playbackRate）で変えるので、鳴らす側がこの倍率を掛ける。高さと長さが一緒に変わる分は、
   * モデルに渡す高さ（speakingPitch）と速さ（speakingSpeed）で打ち消す。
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

/** 仕上げる（渡した波をそのまま書き換える）。鳴らすときに `shape.size` を再生の速さに掛ける。 */
export function finishVoice(audio: Float32Array, sampleRate: number, shape: VoiceShape): void {
  // 鳴らすときに size 倍になるので、その分だけ境をずらす
  if (shape.tone !== 0) shelve(audio, sampleRate, TONE_FROM / shape.size, shape.tone);
  level(audio);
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
