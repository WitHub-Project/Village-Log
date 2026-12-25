import type { VoiceShape } from './shape';

/**
 * CPU のキャラクターの声（UX-25・UX-26。ADR 0038・0039）。肖像と性格に合わせて、モデルの声（男女1つずつ）から作る。
 * モデルの声の高さは yamato が約190Hz、mio が約460Hz（どちらも話し声としては高い）。
 */
export interface CharacterVoice extends VoiceShape {
  /** モデルの声の名前。 */
  readonly voice: 'yamato' | 'mio';
  /** 声の高さの倍率（1でそのまま、2で1オクターブ上）。 */
  readonly pitch: number;
  /** 抑揚の幅の倍率（1でモデルのまま）。1.6 を超えると言葉が聞き取りにくくなる。 */
  readonly range: number;
  /** 話す速さの倍率。 */
  readonly speed: number;
  /** 気持ちの出しやすさ。質問・強い調子などで、声をどれだけ変えるか（1で標準）。 */
  readonly mood: number;
  /** 文の終わりの伸ばし方の倍率。 */
  readonly tail: number;
}

export const CHARACTER_VOICES: Readonly<Record<string, CharacterVoice>> = {
  // 穏やか（ゆっくり、やわらかく、語尾を伸ばす）
  taku: { voice: 'yamato', pitch: 0.8, size: 1, speed: 0.95, range: 1.15, tone: -2, mood: 0.8, tail: 1.2 },
  haru: { voice: 'mio', pitch: 0.76, size: 0.92, speed: 0.93, range: 1.2, tone: -2, mood: 0.9, tail: 1.25 },
  hina: { voice: 'mio', pitch: 0.92, size: 1.02, speed: 0.97, range: 1.3, tone: 0, mood: 1.1, tail: 1.2 },
  // 強気（低く、張りのある声。語尾を短く切る）
  ren: { voice: 'yamato', pitch: 0.72, size: 0.94, speed: 1.12, range: 1.4, tone: 3, mood: 1.2, tail: 0.9 },
  gaku: { voice: 'yamato', pitch: 0.6, size: 0.84, speed: 0.96, range: 1.2, tone: 1, mood: 0.8, tail: 1 },
  rui: { voice: 'mio', pitch: 0.6, size: 0.83, speed: 1.06, range: 1.35, tone: 2, mood: 1.1, tail: 1.05 },
  // 慎重（抑揚は控えめ）
  sou: { voice: 'yamato', pitch: 0.94, size: 1.07, speed: 0.92, range: 1, tone: -3, mood: 0.7, tail: 1.1 },
  kei: { voice: 'yamato', pitch: 0.66, size: 0.92, speed: 1.02, range: 1.1, tone: 2, mood: 0.7, tail: 0.95 },
  mio: { voice: 'mio', pitch: 0.7, size: 0.93, speed: 1, range: 1.05, tone: 1, mood: 0.7, tail: 1 },
  chika: { voice: 'mio', pitch: 0.65, size: 0.87, speed: 0.94, range: 1.15, tone: -1, mood: 0.8, tail: 1.15 },
  // おしゃべり（速く、抑揚を大きく）
  yuma: { voice: 'yamato', pitch: 1, size: 1.02, speed: 1.14, range: 1.45, tone: 2, mood: 1.4, tail: 1.1 },
  alice: { voice: 'mio', pitch: 1.05, size: 0.98, speed: 1.14, range: 1.4, tone: 3, mood: 1.4, tail: 1.2 },
};

/** モデルに渡す速さ。響きを再生の速さで変える分を打ち消す。 */
export const speakingSpeed = (v: Pick<CharacterVoice, 'speed' | 'size'>): number => v.speed / v.size;

/** モデルに渡す高さのずれ（自然対数。0でそのまま）。響きを再生の速さで変える分を打ち消す。 */
export const speakingPitch = (v: Pick<CharacterVoice, 'pitch' | 'size'>): number =>
  Math.log(v.pitch / v.size);
