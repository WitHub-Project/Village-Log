import type { PlayerId } from './ids';

/** CPU の性格（付録A）。 */
export const PERSONALITIES = ['calm', 'bold', 'careful', 'chatty'] as const;
export type Personality = (typeof PERSONALITIES)[number];

export type Gender = 'male' | 'female';

export interface CpuProfile {
  readonly personality: Personality;
  readonly gender: Gender;
  /** characters.v1.json のキャラクター ID。 */
  readonly characterId?: string;
}

/** プレイヤー（設計 4.1）。 */
export interface Player {
  readonly id: PlayerId;
  readonly name: string;
  /** 読み（音声認識の補正と名前の照合に使う）。 */
  readonly reading?: string;
  /** 座席マップ上の位置（自分＝0、時計回り）。 */
  readonly seat: number;
  readonly color: string;
  readonly cpu?: CpuProfile;
}
