import type { Board } from '../../board';
import type { CpuLineCategory, CpuLineSet, UtteranceCategory } from '../../content';
import type { Winner } from '../../rules/victory';
import type { Color, PlayerId, Role } from '../../types';
import type { Conversation } from '../conversation';
import type { CpuIntent } from '../intent';
import type { CpuView } from '../view';

/** 状況判定に使う、直近の出来事（GM が渡す）。 */
export interface SituationEvents {
  /** 今朝襲撃された人。 */
  readonly attacked?: PlayerId;
  readonly peaceful?: boolean;
  /** 直前に処刑された人。 */
  readonly executed?: PlayerId;
  /** 決選になった。 */
  readonly runoff?: boolean;
  /** 自分が処刑される（遺言）。 */
  readonly beingExecuted?: boolean;
  /** 最終日（今日の処刑を間違えると負ける）。 */
  readonly finalDay?: boolean;
  /** 人狼陣営が数で上回った（パワープレイ）。 */
  readonly powerPlay?: boolean;
  readonly winner?: Winner;
  /** あなたが直前に発言した。 */
  readonly youSpoke?: boolean;
  /** 今日の会話の流れ（同じラウンドで先に出た発言まで）。 */
  readonly conversation?: Conversation;
  /** その日の何ラウンド目か（1から）。 */
  readonly round?: number;
  /** はじめにいた人狼の数（構成で決まる）。 */
  readonly wolves?: number;
}

/** 直前の発言（次に話す人は、これを聞いてから決める。UX-15）。 */
export interface Cue {
  readonly speaker: PlayerId;
  /** 何をした発言か。 */
  readonly act: UtteranceCategory;
  /** 話しかけた相手。 */
  readonly to?: PlayerId;
  /** 話題にした人（疑った人・庇った人・結果の人・信じた占い師など）。 */
  readonly about?: PlayerId;
  readonly color?: Color;
  /** CPU のセリフのセット（あなたの発言にはない）。 */
  readonly setId?: string;
  /** みんなへの問いかけなら、答えになる発言のカテゴリ。 */
  readonly asks?: CpuLineCategory;
}

export interface SituationInput {
  readonly board: Board;
  readonly view: CpuView;
  readonly intent: CpuIntent;
  readonly events: SituationEvents;
  /** あなた（ユーザー）。 */
  readonly you?: PlayerId;
  readonly cue?: Cue;
}

/** 当てはまったときの強さ（0〜1）と、差し込み欄の追加の対象。 */
export interface SituationMatch {
  readonly strength: number;
  /** {対象} を意図の対象から差し替える（朝の襲撃された人など）。 */
  readonly target?: PlayerId;
  readonly target2?: PlayerId;
  readonly target3?: PlayerId;
  /** {数} に入れる数。 */
  readonly count?: number;
  /** {色} を意図の結果から差し替える。 */
  readonly color?: Color;
  /** {役職} を名乗った役職から差し替える（正体の明かし）。 */
  readonly role?: Role;
}

/** セットの状況判定。当てはまらなければ null。 */
export type Judge = (input: SituationInput) => SituationMatch | null;

export interface SituationCandidate {
  readonly set: CpuLineSet;
  readonly match: SituationMatch;
  /** 登録された判定でなく、カテゴリの既定のセットで埋めたもの。 */
  readonly fallback: boolean;
}
