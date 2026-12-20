import type { RoleCounts } from './roles';

/** 初日の占い（設計 4.1）。random-white はランダムな白、free は自由に占う、none は占いなし。 */
export type FirstNightSeer = 'random-white' | 'free' | 'none';

/** 決選投票も同数だったときの扱い。none は処刑なし、random はシード乱数で決める。 */
export type RunoffTie = 'none' | 'random';

/** レギュレーション（設計 4.1。決選の同数の扱いを加えた。CNT-07）。 */
export interface Regulation {
  readonly id: string;
  readonly name: string;
  readonly roles: RoleCounts;
  readonly firstNightSeer: FirstNightSeer;
  /** 初日の夜に襲撃があるか。 */
  readonly firstNightAttack: boolean;
  /** 同じ人を続けて護衛してよいか。 */
  readonly consecutiveGuard: boolean;
  /** 推理の内訳条件「村人陣営は役職を騙らない」（仕様 5.4。設定で弱められる）。 */
  readonly villagersNeverLie: boolean;
  readonly runoffTie: RunoffTie;
}
