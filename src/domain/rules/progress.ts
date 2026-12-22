import { pick, type Rng } from '../gm/rng';
import { invariant } from '../shared/assert';
import type { Fact, Phase, PlayerId, Regulation } from '../types';
import type { Winner } from './victory';

/**
 * 段階の遷移（設計 4.2。RULE-02）。ソロでは GM が、リアル支援ではあなたのタップが同じ遷移をたどる。
 * 遷移は `phase` の事実として返し、振り返りと再現テストで同じ流れをたどれるようにする。
 */
export interface Clock {
  readonly day: number;
  readonly phase: Phase;
}

export const START_CLOCK: Clock = { day: 0, phase: 'setup' };

/** 投票の結果。 */
export type VoteOutcome =
  | { readonly kind: 'execute'; readonly target: PlayerId }
  | { readonly kind: 'runoff'; readonly candidates: readonly PlayerId[] }
  | { readonly kind: 'noExecution' };

export type ProgressEvent =
  /** setup → night0（人数・配役・座席が確定した）。 */
  | { readonly type: 'begin' }
  /** night0・night → morning（夜の行動がそろった）。日が1つ進む。 */
  | { readonly type: 'endNight' }
  /** morning → day、勝敗が決まっていれば ended（襲撃結果の発表の後に判定する）。 */
  | { readonly type: 'endMorning'; readonly winner: Winner | null }
  /** day → vote（議論の時間が終わった、または投票に進むと決めた）。 */
  | { readonly type: 'startVote' }
  /** vote → day（誰も投票する前に議論へ戻る。ソロの「← プレイ画面へ」。UX-12）。決選からは戻れない。 */
  | { readonly type: 'backToTalk' }
  /** vote → execution・runoff・night、runoff → execution・night。 */
  | { readonly type: 'countVotes'; readonly outcome: VoteOutcome }
  /** execution → night、勝敗が決まっていれば ended（処刑の後に判定する）。 */
  | { readonly type: 'endExecution'; readonly winner: Winner | null };

export interface Step {
  readonly clock: Clock;
  /** 記録する事実（段階の事実と、処刑のときは処刑の事実）。 */
  readonly facts: readonly Fact[];
  readonly winner?: Winner;
}

const phaseFact = (day: number, phase: Phase): Fact => ({ kind: 'phase', day, phase });

function to(day: number, phase: Phase, extra: readonly Fact[] = [], winner?: Winner): Step {
  return { clock: { day, phase }, facts: [...extra, phaseFact(day, phase)], ...(winner ? { winner } : {}) };
}

/** 次の段階を返す。表にない遷移は例外にする。 */
export function progress(clock: Clock, event: ProgressEvent): Step {
  const { day, phase } = clock;
  const bad = (): never => {
    throw new Error(`段階 ${phase} では ${event.type} に進めない`);
  };
  switch (event.type) {
    case 'begin':
      return phase === 'setup' ? to(0, 'night0') : bad();
    case 'endNight':
      return phase === 'night0' || phase === 'night' ? to(day + 1, 'morning') : bad();
    case 'endMorning':
      if (phase !== 'morning') return bad();
      return event.winner ? to(day, 'ended', [], event.winner) : to(day, 'day');
    case 'startVote':
      return phase === 'day' ? to(day, 'vote') : bad();
    case 'backToTalk':
      return phase === 'vote' ? to(day, 'day') : bad();
    case 'countVotes': {
      if (phase !== 'vote' && phase !== 'runoff') return bad();
      const o = event.outcome;
      if (o.kind === 'execute') return to(day, 'execution', [{ kind: 'execute', day, target: o.target }]);
      if (o.kind === 'runoff') {
        invariant(phase === 'vote', '決選の同数は decideVote で処刑なしか抽選にする');
        invariant(o.candidates.length >= 2, '決選の候補は2人以上');
        return to(day, 'runoff');
      }
      return to(day, 'night');
    }
    case 'endExecution':
      if (phase !== 'execution') return bad();
      return event.winner ? to(day, 'ended', [], event.winner) : to(day, 'night');
  }
}

/** その段階で受け付けるできごと。 */
export function allowedEvents(phase: Phase): ProgressEvent['type'][] {
  switch (phase) {
    case 'setup':
      return ['begin'];
    case 'night0':
    case 'night':
      return ['endNight'];
    case 'morning':
      return ['endMorning'];
    case 'day':
      return ['startVote'];
    case 'vote':
      return ['countVotes', 'backToTalk'];
    case 'runoff':
      return ['countVotes'];
    case 'execution':
      return ['endExecution'];
    case 'ended':
      return [];
  }
}

// ---- 投票 ----

export interface Ballot {
  readonly by: PlayerId;
  readonly target: PlayerId;
}

export interface Tally {
  /** 得票数（票の入った人だけ）。 */
  readonly counts: ReadonlyMap<PlayerId, number>;
  /** 最多得票の人（最初に票が入った順）。 */
  readonly top: readonly PlayerId[];
  readonly max: number;
}

/** 票を数える。同じ人の票は最後の1票だけを数える。 */
export function tally(ballots: readonly Ballot[]): Tally {
  const last = new Map<PlayerId, PlayerId>();
  for (const b of ballots) last.set(b.by, b.target);
  const counts = new Map<PlayerId, number>();
  const order: PlayerId[] = [];
  for (const b of ballots) if (!order.includes(b.target) && last.get(b.by) === b.target) order.push(b.target);
  for (const t of last.values()) counts.set(t, (counts.get(t) ?? 0) + 1);
  const max = Math.max(0, ...counts.values());
  const top = order.filter((p) => counts.get(p) === max && max > 0);
  return { counts, top, max };
}

export interface VoteContext {
  /** 決選投票か。 */
  readonly runoff: boolean;
  readonly regulation: Pick<Regulation, 'runoffTie'>;
  /** 決選が再び同数で、レギュレーションが抽選のときに使う。 */
  readonly rng?: Rng;
}

/**
 * 投票の結果を決める（仕様 6.1・設計 4.2）。最多が1人なら処刑、同数なら決選、
 * 決選も同数ならレギュレーションに従い処刑なし（none）か抽選（random）。票がなければ処刑なし。
 */
export function decideVote(ballots: readonly Ballot[], ctx: VoteContext): VoteOutcome {
  const { top } = tally(ballots);
  if (top.length === 0) return { kind: 'noExecution' };
  if (top.length === 1) return { kind: 'execute', target: top[0]! };
  if (!ctx.runoff) return { kind: 'runoff', candidates: top };
  if (ctx.regulation.runoffTie === 'random') {
    invariant(ctx.rng !== undefined, '決選の抽選には乱数が要る');
    return { kind: 'execute', target: pick(ctx.rng, top) };
  }
  return { kind: 'noExecution' };
}

/** 1票が有効か。理由を返す（有効なら null）。 */
export function validateBallot(
  ballot: Ballot,
  alive: ReadonlySet<PlayerId>,
  candidates?: readonly PlayerId[],
): string | null {
  if (!alive.has(ballot.by)) return '投票する人が生きていない';
  if (!alive.has(ballot.target)) return '投票先が生きていない';
  if (ballot.by === ballot.target) return '自分には投票できない';
  if (candidates && !candidates.includes(ballot.target)) return '決選の候補ではない';
  return null;
}
