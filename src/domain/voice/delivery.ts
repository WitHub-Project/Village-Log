/**
 * セリフの言い方（UX-26。ADR 0039）。1文ごとに、質問は上げる・強い調子は張る・言いよどみは落とす。
 * 画面のセリフは変えない。変えるのは声にするときの高さ・抑揚・速さと、文の終わりの印だけ。
 */
export interface Delivery {
  /** モデルに渡す文（終わりに 。？！ のどれかが付く）。 */
  readonly text: string;
  /** 高さのずれ（自然対数）。 */
  readonly lift: number;
  /** 抑揚の幅と、速さの倍率。 */
  readonly range: number;
  readonly speed: number;
}

/** 文から決まる数（FNV-1a）。 */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return (h ^ (h >>> 13)) >>> 0;
}

/** 半音を、モデルに渡す自然対数の高さにする。 */
const semitones = (n: number) => (n * Math.LN2) / 12;

const ASKED =
  /(です|ます|ません|でした|ました|ある|あるの|思う)か$|(誰|何|なに|なぜ|なんで|どう|どこ|どっち|どちら|どの|いつ).*の$/;

/** 「？」のない質問に「？」を付ける。付けないとモデルは言い切りの下げ調子で読む。 */
function finish(sentence: string): string {
  if (/[。！？!?]$/.test(sentence)) return sentence;
  return sentence + (ASKED.test(sentence) ? '？' : '。');
}

/** 文の調子ごとの、高さ（半音）・抑揚・速さ。 */
function toneOf(sentence: string): Omit<Delivery, 'text'> {
  if (/…|・・/.test(sentence)) return { lift: -1.2, range: 0.9, speed: 0.9 };
  if (/[！!]/.test(sentence)) return { lift: 1.5, range: 1.12, speed: 1.05 };
  if (/[？?]$/.test(sentence)) return { lift: 0.8, range: 1.08, speed: 1 };
  if (/(ぞ|ぜ|だろ|でしょ|わよ)。$/.test(sentence)) return { lift: 0.4, range: 1.1, speed: 1.03 };
  return { lift: 0, range: 1, speed: 1 };
}

/** セリフを文に分け、それぞれの言い方を決める。mood は気持ちの出しやすさ（1で標準）。 */
export function deliver(text: string, mood: number): Delivery[] {
  const sentences = text.match(/[^。！？!?]+[。！？!?]*/g) ?? [];
  return sentences
    .map((s) => s.trim())
    .filter((s) => /[^。！？!?…]/.test(s))
    .map((s, i) => {
      const sentence = finish(s);
      const tone = toneOf(sentence);
      // 同じ調子の文が続いても、毎回まったく同じ言い方にならないようにする（同じ文はいつも同じ）
      const h = hash(`${i}:${sentence}`);
      const [a, b, c] = [h & 255, (h >>> 8) & 255, (h >>> 16) & 255].map((v) => v / 127.5 - 1);
      // 話し始めは少し高く、続く文は落ち着く
      const start = sentences.length > 1 ? (i === 0 ? 0.4 : -0.4) : 0;
      return {
        text: sentence,
        lift: semitones(tone.lift * mood + start + a! * 0.7),
        range: (1 + (tone.range - 1) * mood) * (1 + b! * 0.06),
        speed: (1 + (tone.speed - 1) * mood) * (1 + c! * 0.04),
      };
    });
}

const VOWEL = /^[aiueoAIUEON]$/;
/** 文の最後の母音だけを、tail 倍の長さにする（symbols と frames はモデルが選んだ音と長さ）。 */
export function stretchTail(symbols: readonly string[], frames: ArrayLike<number>, tail: number): number[] {
  let last = symbols.length - 1;
  while (last >= 0 && !VOWEL.test(symbols[last]!)) last--;
  return Array.from(frames, (n, i) => (i === last ? Math.round(n * tail) : n));
}
