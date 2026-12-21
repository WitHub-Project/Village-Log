import type { UserLevel } from '@domain/advice';
import type { AdvicesContent, RulesContent } from '@domain/content';
import type { FactEntry } from '@domain/types';
import { adviseNow, type ShownAdvice } from '../advice/advise';
import type { Review, ReviewInput } from './review';

/**
 * 振り返りの「勝負どころ」（ADV-08。仕様 6.7）。あなたの投票が人狼に当たらなかった最初の日と、
 * 決着の前の最後の議論の日を選び、その日の議論の時点の盤面で発言アドバイスの定型文を出す。
 */
export interface KeyMoment {
  readonly day: number;
  readonly why: string;
  readonly advices: readonly ShownAdvice[];
}

const dayOf = (e: FactEntry) => ('day' in e.fact ? e.fact.day : 0);
/** その日の議論の終わりまで（投票と、その後の処刑・夜は含めない）。 */
const discussionUpTo = (log: readonly FactEntry[], day: number) =>
  log.filter((e) => {
    const d = dayOf(e);
    if (d < day) return true;
    if (d > day) return false;
    return !['vote', 'execute', 'attack', 'suddenDeath'].includes(e.fact.kind) && e.fact.kind !== 'phase';
  });

export function keyMoments(
  input: ReviewInput,
  review: Review,
  opts: {
    readonly advices: AdvicesContent;
    readonly rules: Pick<
      RulesContent,
      'features' | 'hiddenRoleWeights' | 'contradictions' | 'adviceWeights' | 'recentWindowMs'
    >;
    readonly level: UserLevel;
  },
): KeyMoment[] {
  const voteDays = [...new Set(review.votes.filter((v) => !v.runoff).map((v) => v.day))];
  const missed = review.votes.find((v) => !v.runoff && !v.hit)?.day;
  const last = voteDays[voteDays.length - 1];
  const picks: { day: number; why: string }[] = [];
  if (missed !== undefined) picks.push({ day: missed, why: 'あなたの投票が人狼に当たらなかった日' });
  if (last !== undefined && last !== missed) picks.push({ day: last, why: '決着の前の最後の議論' });
  const knowledge = input.knowledge[input.you];
  // 記録係（席にいない）にはアドバイスの見返しはない
  if (!knowledge || !input.players.includes(input.you)) return [];
  return picks.map(({ day, why }) => ({
    day,
    why,
    advices: adviseNow({
      players: input.players,
      names: input.names,
      you: input.you,
      day,
      phase: 'day',
      log: discussionUpTo(input.log, day),
      regulation: input.regulation,
      knowledge: { ...knowledge, privateResults: knowledge.privateResults.filter((r) => r.day <= day) },
      rules: opts.rules,
      advices: opts.advices,
      level: opts.level,
      now: 0,
      seed: day,
    }).slice(0, 2),
  }));
}
