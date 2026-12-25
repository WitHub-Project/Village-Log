import type { VoiceShape } from './shape';
import { naturalPitch, type SpeakerTraits } from './speaker';

/**
 * CPU のキャラクターの声（UX-25・UX-26・UX-28。ADR 0038〜0040）。肖像と性格に合わせる。
 */
export interface CharacterVoice extends VoiceShape, SpeakerTraits {
  /** 声の高さの目安（Hz）。実際の高さは、話し方によってこれより少し高くも低くもなる。 */
  readonly hz: number;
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
  /** 眼鏡とカーディガン。利用者が選んだ声（2026-12-26）。 */
  taku: {
    ...{ blend: 0, breath: 0, clarity: 1, rough: 1.2, quirk: 0 },
    ...{ hz: 140, size: 1, tone: -2, range: 1.15, speed: 0.95, mood: 0.8, tail: 1.2 },
  },
  /** 金髪と革ジャン。張りのある、勢いのある声。 */
  ren: {
    ...{ blend: 0, breath: 0, clarity: 1, rough: 1.2, quirk: 0 },
    ...{ hz: 126, size: 0.94, tone: 3, range: 1.4, speed: 1.12, mood: 1.2, tail: 0.9 },
  },
  /** スーツと腕組み。低く重い声。 */
  gaku: {
    ...{ blend: 0, breath: 0, clarity: 1, rough: 1.2, quirk: 0 },
    ...{ hz: 105, size: 0.84, tone: 1, range: 1.2, speed: 0.96, mood: 0.8, tail: 1 },
  },
  /** 黒いフード。利用者が選んだ声（2026-12-26）。 */
  sou: {
    ...{ blend: 0, breath: 0, clarity: 1, rough: 1.2, quirk: 0 },
    ...{ hz: 164.5, size: 1.07, tone: -3, range: 1, speed: 0.92, mood: 0.7, tail: 1.1 },
  },
  /** 眼鏡とコート。低めで落ち着いた声。 */
  kei: {
    ...{ blend: 0, breath: 0, clarity: 1, rough: 1.2, quirk: 0 },
    ...{ hz: 115.5, size: 0.92, tone: 2, range: 1.1, speed: 1.02, mood: 0.7, tail: 0.95 },
  },
  /** 柄シャツと首飾り。軽くて明るい声。 */
  yuma: {
    ...{ blend: 0, breath: 0, clarity: 1, rough: 1.2, quirk: 0 },
    ...{ hz: 175, size: 1.02, tone: 2, range: 1.45, speed: 1.14, mood: 1.4, tail: 1.1 },
  },
  /** ニットとマフラー。息の多い、包むような声。利用者が選んだ声（2026-12-26）。 */
  haru: {
    ...{ blend: 0.8, breath: 1.2, clarity: 0.9, rough: 0, quirk: 7 },
    ...{ hz: 262, size: 0.95, tone: -4, range: 1.15, speed: 0.9, mood: 0.8, tail: 1.3 },
  },
  /** ポニーテール。若くて素直な、息の混じった声。利用者が選んだ声（2026-12-26）。 */
  hina: {
    ...{ blend: 0.9, breath: 0.8, clarity: 1, rough: 0, quirk: 0 },
    ...{ hz: 338, size: 1.04, tone: -2, range: 1.15, speed: 0.98, mood: 1, tail: 1.2 },
  },
  /** 短い黒髪と赤い革ジャン。低くて強い声。 */
  rui: {
    ...{ blend: 1, breath: 0, clarity: 1, rough: 0, quirk: 0 },
    ...{ hz: 264, size: 0.83, tone: 2, range: 1.35, speed: 1.06, mood: 1.1, tail: 1.05 },
  },
  /** 眼鏡とジャケット。落ち着いた、はっきりした声。 */
  mio: {
    ...{ blend: 1, breath: 0, clarity: 1, rough: 0, quirk: 0 },
    ...{ hz: 308, size: 0.93, tone: 1, range: 1.05, speed: 1, mood: 0.7, tail: 1 },
  },
  /** まとめ髪とスカーフ。落ち着いた大人の声。 */
  chika: {
    ...{ blend: 1, breath: 0, clarity: 1, rough: 0, quirk: 0 },
    ...{ hz: 286, size: 0.87, tone: -1, range: 1.15, speed: 0.94, mood: 0.8, tail: 1.15 },
  },
  /** ベレー帽とウインク。高く弾む声。 */
  alice: {
    ...{ blend: 1, breath: 0, clarity: 1, rough: 0, quirk: 0 },
    ...{ hz: 462, size: 0.98, tone: 3, range: 1.4, speed: 1.14, mood: 1.4, tail: 1.2 },
  },
};

/** モデルに渡す速さ。響きを再生の速さで変える分を打ち消す。 */
export const speakingSpeed = (v: Pick<CharacterVoice, 'speed' | 'size'>): number => v.speed / v.size;

/** モデルに渡す高さのずれ（自然対数。0でそのまま）。響きを再生の速さで変える分を打ち消す。 */
export const speakingPitch = (v: Pick<CharacterVoice, 'hz' | 'size' | 'blend'>): number =>
  Math.log(v.hz / v.size / naturalPitch(v.blend));
