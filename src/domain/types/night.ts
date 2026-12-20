import type { PlayerId } from './ids';

/** 夜の行動の種類。 */
export type NightActionKind = 'attack' | 'divine' | 'guard';

/**
 * GM が記録する夜の行動（秘匿。GAP-09）。公開の事実にはせず、ソロでは暗号化して保存する。
 * 襲撃は人狼全員の希望をまとめた結果を1件にする。
 */
export interface NightAction {
  readonly day: number;
  readonly kind: NightActionKind;
  readonly actor: PlayerId;
  readonly target: PlayerId;
}
