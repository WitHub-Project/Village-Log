import { teamOf, type PlayerId } from '../../types';
import {
  aliveOthers,
  claimantsOf,
  isPending,
  isQuiet,
  relationsToday,
  roleOf,
  seen,
  selfOf,
  suspects,
  yes,
} from './helpers';
import type { Judge, SituationInput } from './types';

/** ユーザーへの反応・雑談と反応・パワープレイ（32セット。CPU-11）。 */

const me = (s: SituationInput) => selfOf(s);
const day = (s: SituationInput) => s.board.day;
const topWolf = (s: SituationInput) => {
  const [top] = suspects(s);
  return top !== undefined ? (seen(s).result.wolf[top] ?? 0) : 0;
};
/** 今日もう話した（会話の流れがあるときだけ見る）。 */
const talkedNow = (s: SituationInput, p: PlayerId) => s.events.conversation?.lastTalk.has(p) ?? false;
/** あなたへの反応の対象（意図の対象があなたのとき）。 */
const you = (s: SituationInput) =>
  s.intent.target !== undefined && s.intent.target === s.you ? s.you : undefined;

export const CHAT_JUDGES: Readonly<Record<string, Judge>> = {
  'L-245': (s) =>
    s.board.cos.some((c) => c.day === day(s) && c.by !== me(s)) ||
    s.board.results.some((r) => r.day === day(s) && r.by !== me(s))
      ? yes(0.4)
      : null,
  'L-246': (s) => (relationsToday(s, 'answer').length > 0 ? yes(0.35) : null),
  'L-247': (s) =>
    claimantsOf(s, 'seer').length >= 3 || relationsToday(s, 'suspect').length >= 6 ? yes(0.5) : null,
  'L-248': (s) => {
    const c = s.events.conversation;
    // ほんとうに会話が少ないときだけ（1ラウンドに3人に1人も話していない）
    if (c && c.talks * 3 >= (aliveOthers(s).length + 1) * ((s.events.round ?? 1) - 1)) return null;
    return day(s) >= 1 && relationsToday(s).length === 0 ? yes(0.4) : null;
  },
  'L-249': (s) => (s.events.finalDay || day(s) <= 1 ? yes(0.3) : null),
  'L-250': (s) => (relationsToday(s, 'defend').some((r) => r.to === me(s)) ? yes(0.6) : null),
  'L-251': (s) => (relationsToday(s, 'object').some((r) => r.to === me(s)) ? yes(0.55) : null),
  'L-252': (s) => (day(s) <= 1 && s.board.deaths.length === 0 ? yes(0.2) : null),
  'L-253': (s) => {
    const counts = new Map<string, number>();
    for (const r of relationsToday(s, 'suspect'))
      if (r.to !== me(s)) counts.set(r.to, (counts.get(r.to) ?? 0) + 1);
    return [...counts.values()].some((n) => n >= 3) ? yes(0.35) : null;
  },
  'L-254': () => yes(0.15),
  'L-255': (s) => (day(s) >= 2 && relationsToday(s).length >= 4 ? yes(0.3) : null),
  'L-256': (s) => (relationsToday(s, 'suspect').some((r) => r.to === me(s)) ? yes(0.5) : null),
  'L-257': (s) => (!relationsToday(s).some((r) => r.from === me(s)) ? yes(0.3) : null),
  'L-258': (s) => {
    const [a, b] = suspects(s);
    const w = seen(s).result.wolf;
    return a !== undefined && b !== undefined && (w[a] ?? 0) - (w[b] ?? 0) < 0.05 ? yes(0.3) : null;
  },
  'L-259': (s) =>
    day(s) <= 1 && s.you !== undefined && s.you !== me(s) ? yes(0.6, { target: s.you }) : null,
  'L-260': (s) => (topWolf(s) >= 0.7 ? yes(0.4) : null),
  'L-261': (s) => (topWolf(s) < 0.4 ? yes(0.35) : null),
};

export const USER_JUDGES: Readonly<Record<string, Judge>> = {
  'L-278': (s) => {
    const y = you(s);
    return y !== undefined && (relationsToday(s).some((r) => r.from === y) || talkedNow(s, y))
      ? yes(0.4)
      : null;
  },
  'L-279': (s) => {
    const y = you(s);
    if (y === undefined) return null;
    if (s.events.conversation) return isQuiet(s, y) ? yes(0.5) : null;
    return !relationsToday(s).some((r) => r.from === y) ? yes(0.5) : null;
  },
  'L-280': (s) => {
    const y = you(s);
    return y !== undefined && isPending(s, y) && relationsToday(s, 'question').some((r) => r.to === y)
      ? yes(0.75)
      : null;
  },
  'L-281': (s) => {
    const y = you(s);
    const [top] = suspects(s);
    return y !== undefined &&
      top !== undefined &&
      relationsToday(s, 'suspect').some((r) => r.from === y && r.to === top)
      ? yes(0.7)
      : null;
  },
  'L-282': (s) => {
    const y = you(s);
    return y !== undefined &&
      relationsToday(s, 'suspect').some(
        (r) => r.from === y && r.to !== me(s) && (seen(s).result.wolf[r.to] ?? 0) < 0.2,
      )
      ? yes(0.6)
      : null;
  },
  'L-283': (s) => {
    const y = you(s);
    return y !== undefined && s.board.cos.some((c) => c.by === y && c.day === day(s)) ? yes(0.85) : null;
  },
  'L-284': (s) => {
    const y = you(s);
    const blacks = new Set(s.board.results.filter((r) => r.result === 'black').map((r) => r.target));
    return y !== undefined &&
      s.board.relations.some((r) => r.from === y && r.type === 'suspect' && blacks.has(r.to))
      ? yes(0.6)
      : null;
  },
  'L-285': (s) => {
    const y = you(s);
    return y !== undefined && (s.board.stats[y]?.opinionChanges ?? 0) >= 1 ? yes(0.5) : null;
  },
  'L-286': (s) => {
    const y = you(s);
    return y !== undefined &&
      s.board.declarations.filter((d) => d.day === day(s) && d.target === y).length >= 2
      ? yes(0.8)
      : null;
  },
  'L-287': (s) => {
    const y = you(s);
    return y !== undefined && s.board.results.some((r) => r.by === y && r.day === day(s)) ? yes(0.85) : null;
  },
  'L-288': (s) => {
    const y = you(s);
    return y !== undefined && relationsToday(s, 'suspect').some((r) => r.from === y && r.to === me(s))
      ? yes(0.85)
      : null;
  },
  'L-289': (s) => {
    const y = you(s);
    return y !== undefined && relationsToday(s, 'defend').some((r) => r.from === y && r.to === me(s))
      ? yes(0.85)
      : null;
  },
};

export const POWER_PLAY_JUDGES: Readonly<Record<string, Judge>> = {
  'L-298': (s) => (s.events.powerPlay ? yes(0.9) : null),
  'L-299': (s) => (s.events.powerPlay && roleOf(s) === 'madman' ? yes(0.95) : null),
  'L-300': (s) => (s.events.powerPlay && teamOf(roleOf(s)) === 'village' ? yes(0.9) : null),
};
