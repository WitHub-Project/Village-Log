import type { VoiceShape } from './shape';

/**
 * CPU のキャラクターの声（UX-25。ADR 0038）。肖像と性格に合わせて、モデルの声（男女1つずつ）を作り変える。
 * モデルの声の高さは yamato が約190Hz、mio が約460Hz（どちらも話し声としては高い）。
 */
export interface CharacterVoice extends VoiceShape {
  /** モデルの声の名前。 */
  readonly voice: 'yamato' | 'mio';
  /** 話す速さの倍率。 */
  readonly speed: number;
}

export const CHARACTER_VOICES: Readonly<Record<string, CharacterVoice>> = {
  // 穏やか（ゆっくり、やわらかく）
  taku: { voice: 'yamato', pitch: 0.8, size: 1, speed: 0.92, range: 0.85, tone: -3 },
  haru: { voice: 'mio', pitch: 0.76, size: 0.92, speed: 0.9, range: 0.9, tone: -3 },
  hina: { voice: 'mio', pitch: 0.92, size: 1.02, speed: 0.95, range: 1.05, tone: 0 },
  // 強気（低く、張りのある声）
  ren: { voice: 'yamato', pitch: 0.72, size: 0.94, speed: 1.1, range: 1.15, tone: 4 },
  gaku: { voice: 'yamato', pitch: 0.6, size: 0.84, speed: 0.95, range: 0.75, tone: 0 },
  rui: { voice: 'mio', pitch: 0.6, size: 0.83, speed: 1.05, range: 1.15, tone: 2 },
  // 慎重（抑揚を抑えて）
  sou: { voice: 'yamato', pitch: 0.94, size: 1.07, speed: 0.9, range: 0.65, tone: -4 },
  kei: { voice: 'yamato', pitch: 0.66, size: 0.92, speed: 1, range: 0.75, tone: 2 },
  mio: { voice: 'mio', pitch: 0.7, size: 0.93, speed: 0.97, range: 0.65, tone: 1 },
  chika: { voice: 'mio', pitch: 0.65, size: 0.87, speed: 0.92, range: 0.8, tone: -1 },
  // おしゃべり（速く、抑揚を大きく）
  yuma: { voice: 'yamato', pitch: 1, size: 1.02, speed: 1.13, range: 1.25, tone: 3 },
  alice: { voice: 'mio', pitch: 1.05, size: 0.98, speed: 1.15, range: 1.25, tone: 4 },
};

/** モデルに渡す速さ。響きを再生の速さで変える分を打ち消す。 */
export const speakingSpeed = (v: Pick<CharacterVoice, 'speed' | 'size'>): number => v.speed / v.size;
