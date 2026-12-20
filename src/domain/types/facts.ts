import type { FactId, PlayerId } from './ids';
import type { Phase } from './phase';
import type { Role } from './roles';

export type Color = 'white' | 'black';

/** 発言の関係（設計 4.1 の4種に、GAP-09 の質問と回答を足した）。 */
export const RELATION_TYPES = ['suspect', 'defend', 'agree', 'object', 'question', 'answer'] as const;
export type RelationType = (typeof RELATION_TYPES)[number];

export type DeathCause = 'execute' | 'attack' | 'suddenDeath';

export interface CoFact {
  readonly kind: 'co';
  readonly day: number;
  readonly by: PlayerId;
  readonly role: Role;
}
export interface CoWithdrawFact {
  readonly kind: 'coWithdraw';
  readonly day: number;
  readonly by: PlayerId;
}
/** 非 CO の宣言（GAP-09）。 */
export interface NonCoFact {
  readonly kind: 'nonCo';
  readonly day: number;
  readonly by: PlayerId;
}
export interface DivineFact {
  readonly kind: 'divine';
  readonly day: number;
  readonly by: PlayerId;
  readonly target: PlayerId;
  readonly result: Color;
}
export interface MediumFact {
  readonly kind: 'medium';
  readonly day: number;
  readonly by: PlayerId;
  readonly target: PlayerId;
  readonly result: Color;
}
export interface GuardClaimFact {
  readonly kind: 'guardClaim';
  readonly day: number;
  readonly by: PlayerId;
  readonly target: PlayerId;
}
export interface VoteDeclareFact {
  readonly kind: 'voteDeclare';
  readonly day: number;
  readonly by: PlayerId;
  readonly target: PlayerId;
}
export interface VoteFact {
  readonly kind: 'vote';
  readonly day: number;
  readonly by: PlayerId;
  readonly target: PlayerId;
  readonly runoff: boolean;
}
export interface DeathFact {
  readonly kind: DeathCause;
  readonly day: number;
  readonly target: PlayerId;
}
export interface RelationFact {
  readonly kind: 'relation';
  readonly day: number;
  readonly from: PlayerId;
  readonly to: PlayerId;
  readonly type: RelationType;
}
/** 発言したこと（発言回数・言及回数の元。DOM-01 で足した。ADR-0002）。 */
export interface TalkFact {
  readonly kind: 'talk';
  readonly day: number;
  readonly by: PlayerId;
  /** 発言の中で名前を出した相手。 */
  readonly mentions: readonly PlayerId[];
}
/** 段階の変化（設計 4.2・GAP-09）。 */
export interface PhaseFact {
  readonly kind: 'phase';
  readonly day: number;
  readonly phase: Phase;
}
/** 取り消し。事実を消さずに、取り消しの事実を足す。 */
export interface RetractFact {
  readonly kind: 'retract';
  readonly factId: FactId;
}

/** 事実（設計 4.1 ＋ GAP-09）。追加だけを許し、書き換えない。 */
export type Fact =
  | CoFact
  | CoWithdrawFact
  | NonCoFact
  | DivineFact
  | MediumFact
  | GuardClaimFact
  | VoteDeclareFact
  | VoteFact
  | DeathFact
  | RelationFact
  | TalkFact
  | PhaseFact
  | RetractFact;

export type FactKind = Fact['kind'];

/** 確認待ち・確定・却下。却下と取り消し済みの事実は盤面に入れない。 */
export type FactStatus = 'pending' | 'confirmed' | 'rejected';

export interface FactEntry {
  readonly id: FactId;
  /** 記録した時刻（エポックミリ秒。呼び出し側が渡す）。 */
  readonly at: number;
  readonly fact: Fact;
  readonly status: FactStatus;
  /** 元の発言の ID（音声・自由入力・CPU のセリフ）。 */
  readonly sourceUtteranceId?: string;
  /** 抽出の確信度（0〜1）。手入力・GM は 1。 */
  readonly confidence?: number;
}

/** 事実の主体（発言者・CO 者・投票者など）。死亡と段階と取り消しにはない。 */
export function actorOf(fact: Fact): PlayerId | undefined {
  switch (fact.kind) {
    case 'relation':
      return fact.from;
    case 'execute':
    case 'attack':
    case 'suddenDeath':
    case 'phase':
    case 'retract':
      return undefined;
    default:
      return fact.by;
  }
}

/** 事実の日。取り消しにはない。 */
export function dayOf(fact: Fact): number | undefined {
  return fact.kind === 'retract' ? undefined : fact.day;
}
