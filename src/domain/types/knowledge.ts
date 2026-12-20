import type { DivineFact, MediumFact } from './facts';
import type { PlayerId } from './ids';
import type { Role } from './roles';

/** 騎士が実際に守った記録（本人だけが知る）。 */
export interface GuardRecord {
  readonly kind: 'guard';
  readonly day: number;
  readonly by: PlayerId;
  readonly target: PlayerId;
}

/** 本人だけが知る本当の結果。 */
export type PrivateResult = DivineFact | MediumFact | GuardRecord;

/** ある人が知っていること（設計 4.1）。あなた、または各 CPU。記録係モードでは self も role もない。 */
export interface Knowledge {
  readonly self?: PlayerId;
  readonly role?: Role;
  /** 人狼のときの仲間（自分を含まない）。 */
  readonly wolfMates?: readonly PlayerId[];
  readonly privateResults: readonly PrivateResult[];
}

export const EMPTY_KNOWLEDGE: Knowledge = { privateResults: [] };
