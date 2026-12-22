import { activeCos, alivePlayers } from '../../board';
import { topLines } from '../../inference/lines';
import { remainingExecutions } from '../../rules/victory';
import type { PlayerId, RelationType } from '../../types';
import {
  believes,
  claimantsOf,
  claimedRole,
  evidenceOf,
  grays,
  relationsToday,
  seen,
  selfOf,
  spokeToday,
  suspects,
  trusted,
  yes,
} from './helpers';
import type { Judge, SituationInput } from './types';

/** 真贋考察・ライン考察・内訳考察・まとめ・意見変更・保留（54セット。CPU-10）。 */

const me = (s: SituationInput) => selfOf(s);
const others = (ps: readonly PlayerId[], s: SituationInput) => ps.filter((p) => p !== me(s));
const wolfSeen = (s: SituationInput, p: PlayerId) => seen(s).result.wolf[p] ?? 0;
const alive = (s: SituationInput, p: PlayerId) => s.board.status[p]?.alive !== false;
const seerTruth = (s: SituationInput, p: PlayerId) => seen(s).claimTruth.seer[p] ?? 0;
/** 自分以外の占い師 CO（本物らしい順）。 */
const rivalSeers = (s: SituationInput) =>
  others(claimantsOf(s, 'seer'), s).sort((a, b) => seerTruth(s, b) - seerTruth(s, a));
/** 生きている人狼の見込みの数。 */
const wolvesLeft = (s: SituationInput) =>
  Math.max(1, Math.round(alivePlayers(s.board).reduce((n, p) => n + (seen(s).result.wolf[p] ?? 0), 0)));
const mutual = (s: SituationInput, type: RelationType) => {
  for (const r of s.board.relations)
    if (
      r.type === type &&
      r.from !== me(s) &&
      r.to !== me(s) &&
      s.board.relations.some((x) => x.type === type && x.from === r.to && x.to === r.from)
    )
      return [r.from, r.to] as const;
  return undefined;
};
const sameVoters = (s: SituationInput) => {
  const days = [...new Set(s.board.votes.filter((v) => !v.runoff).map((v) => v.day))];
  if (days.length < 2) return undefined;
  const voteOf = (p: PlayerId, d: number) =>
    s.board.votes.find((v) => v.by === p && v.day === d && !v.runoff)?.target;
  const ps = others(s.board.players, s);
  for (const a of ps)
    for (const b of ps)
      if (a < b && days.every((d) => voteOf(a, d) !== undefined && voteOf(a, d) === voteOf(b, d)))
        return [a, b] as const;
  return undefined;
};

export const SUMMARIZE_JUDGES: Readonly<Record<string, Judge>> = {
  'L-185': (s) => {
    const seers = claimantsOf(s, 'seer');
    const [medium] = claimantsOf(s, 'medium');
    if (seers.length !== 2 || medium === undefined || [...seers, medium].includes(me(s))) return null;
    return yes(0.8, { target: seers[0]!, target2: seers[1]!, target3: medium });
  },
  'L-186': (s) => {
    const known = trusted(s);
    const white = known.find((r) => r.result === 'white' && r.target !== me(s))?.target;
    const black = known.find((r) => r.result === 'black' && r.target !== me(s) && r.target !== white)?.target;
    return white !== undefined && black !== undefined ? yes(0.7, { target: white, target2: black }) : null;
  },
  'L-187': (s) => {
    const [a, b] = grays(s);
    return a !== undefined && b !== undefined ? yes(0.5, { target: a, target2: b }) : null;
  },
  'L-188': (s) =>
    s.board.day >= 2 ? yes(0.5, { count: remainingExecutions(alivePlayers(s.board).length) }) : null,
  'L-189': (s) => (rivalSeers(s).length >= 2 ? yes(0.6) : null),
  'L-190': (s) => {
    const [top] = suspects(s);
    return top !== undefined ? yes(0.5, { target: top }) : null;
  },
  'L-191': (s) => {
    const e = s.events.executed;
    const r =
      e !== undefined ? s.board.results.find((x) => x.kind === 'medium' && x.target === e) : undefined;
    return r && e !== me(s) ? yes(0.75, { target: r.target, color: r.result }) : null;
  },
  'L-192': (s) => {
    const v = s.board.votes.find((x) => x.day === s.board.day - 1 && x.by !== me(s) && x.target !== me(s));
    return v ? yes(0.45, { target: v.by, target2: v.target }) : null;
  },
  'L-193': (s) => (s.events.finalDay ? yes(0.8, { count: alivePlayers(s.board).length }) : null),
  'L-194': (s) => (s.board.day <= 1 ? yes(0.7) : null),
};

export const TRUTH_JUDGES: Readonly<Record<string, Judge>> = {
  'L-201': (s) => {
    if (claimedRole(s) === 'seer') return null;
    const [best] = rivalSeers(s);
    return best !== undefined && rivalSeers(s).length >= 2 && seerTruth(s, best) >= 0.6
      ? yes(0.7, { target: best })
      : null;
  },
  'L-202': (s) => {
    const worst = rivalSeers(s).at(-1);
    return worst !== undefined && rivalSeers(s).length >= 2 && seerTruth(s, worst) <= 0.4
      ? yes(0.7, { target: worst })
      : null;
  },
  'L-203': (s) => {
    if (claimedRole(s) === 'seer') return null;
    const [a, b] = rivalSeers(s);
    return a !== undefined && b !== undefined && Math.abs(seerTruth(s, a) - seerTruth(s, b)) < 0.2
      ? yes(0.5)
      : null;
  },
  'L-204': (s) => {
    const attacked = others(claimantsOf(s, 'seer'), s).find(
      (p) => believes(s, p, 'seer') && s.board.deaths.some((d) => d.cause === 'attack' && d.target === p),
    );
    return attacked !== undefined ? yes(0.85, { target: attacked }) : null;
  },
  'L-205': (s) => {
    for (const m of s.board.results.filter((r) => r.kind === 'medium'))
      for (const d of s.board.results.filter(
        (r) => r.kind === 'divine' && r.target === m.target && r.result === m.result,
      ))
        if (d.by !== me(s) && believes(s, d.by, 'seer') && seerTruth(s, d.by) >= 0.5)
          return yes(0.8, { target: d.by });
    return null;
  },
  'L-206': (s) => {
    const cos = activeCos(s.board, 'seer').filter((c) => c.by !== me(s));
    if (cos.length < 2) return null;
    const first = [...cos].sort((a, b) => a.day - b.day)[0]!;
    return believes(s, first.by, 'seer') && cos.some((c) => c.day > first.day)
      ? yes(0.45, { target: first.by })
      : null;
  },
  'L-207': (s) => {
    for (const seer of rivalSeers(s).filter((p) => believes(s, p, 'seer'))) {
      const white = s.board.results.find(
        (r) => r.by === seer && r.result === 'white' && alive(s, r.target) && r.target !== me(s),
      );
      if (white && wolfSeen(s, white.target) < 0.2) return yes(0.5, { target: seer });
    }
    return null;
  },
  'L-208': (s) =>
    rivalSeers(s).length >= 2 && Object.values(seen(s).result.madman).some((m) => m > 0) ? yes(0.4) : null,
  'L-209': (s) => {
    const r = s.board.results.find(
      (x) =>
        x.kind === 'divine' &&
        x.result === 'black' &&
        x.by !== me(s) &&
        x.target !== me(s) &&
        wolfSeen(s, x.target) < 0.2,
    );
    return r ? yes(0.7, { target: r.by }) : null;
  },
  'L-210': (s) => {
    const mediums = others(claimantsOf(s, 'medium'), s).sort(
      (a, b) => (seen(s).claimTruth.medium[b] ?? 0) - (seen(s).claimTruth.medium[a] ?? 0),
    );
    return mediums.length >= 2 ? yes(0.75, { target: mediums[0]! }) : null;
  },
  'L-211': (s) => {
    const r = rivalSeers(s);
    return r.length >= 3 || (r.length === 2 && r.every((p) => seerTruth(s, p) < 0.5)) ? yes(0.4) : null;
  },
  'L-212': (s) => {
    const [a, b] = rivalSeers(s);
    if (a === undefined || b === undefined) return null;
    const fight = (x: PlayerId, y: PlayerId) =>
      s.board.relations.some((r) => r.from === x && r.to === y && r.type === 'suspect');
    return fight(a, b) && fight(b, a) ? yes(0.6) : null;
  },
};

export const LINE_JUDGES: Readonly<Record<string, Judge>> = {
  'L-213': (s) => {
    const line = topLines(s.board, undefined, { includeDead: false }).find(
      (l) => l.a !== me(s) && l.b !== me(s),
    );
    return line ? yes(0.6, { target: line.a, target2: line.b }) : null;
  },
  'L-214': (s) => {
    const pair = mutual(s, 'suspect');
    return pair ? yes(0.55, { target: pair[0], target2: pair[1] }) : null;
  },
  'L-215': (s) => {
    const p = others(alivePlayers(s.board), s).find((x) => evidenceOf(s, x, 'lineWithBlack'));
    return p !== undefined ? yes(0.7, { target: p }) : null;
  },
  'L-216': (s) => {
    const pair = sameVoters(s);
    return pair ? yes(0.6, { target: pair[0], target2: pair[1] }) : null;
  },
  'L-217': (s) => (mutual(s, 'defend') ? yes(0.5) : null),
  'L-218': (s) => (mutual(s, 'suspect') ? yes(0.4) : null),
  'L-219': (s) =>
    rivalSeers(s).some(
      (p) => seerTruth(s, p) < 0.4 && s.board.results.some((r) => r.by === p && r.result === 'white'),
    )
      ? yes(0.5)
      : null,
  'L-220': (s) => (topLines(s.board).length === 0 ? yes(0.4) : null),
};

export const BREAKDOWN_JUDGES: Readonly<Record<string, Judge>> = {
  'L-221': (s) => (s.board.day >= 2 ? yes(0.5, { count: wolvesLeft(s) }) : null),
  'L-222': (s) => (rivalSeers(s).length >= 2 ? yes(0.5) : null),
  'L-223': (s) => (claimantsOf(s, 'seer').length >= 3 ? yes(0.9) : null),
  'L-224': (s) => (remainingExecutions(alivePlayers(s.board).length) - wolvesLeft(s) >= 1 ? yes(0.5) : null),
  'L-225': (s) => (s.events.finalDay ? yes(0.8) : null),
  'L-226': (s) =>
    s.board.day >= 3 && alivePlayers(s.board).reduce((n, p) => n + (seen(s).result.madman[p] ?? 0), 0) < 0.5
      ? yes(0.4)
      : null,
  'L-227': (s) =>
    alivePlayers(s.board).length <= 5 && Object.values(seen(s).result.madman).some((m) => m > 0)
      ? yes(0.5)
      : null,
  'L-228': (s) => (s.board.day >= 2 && claimantsOf(s, 'knight').length === 0 ? yes(0.3) : null),
};

export const CHANGE_JUDGES: Readonly<Record<string, Judge>> = {
  'L-229': (s) => {
    const t = s.intent.target;
    return t !== undefined &&
      spokeToday(s, t) &&
      s.board.relations.some((r) => r.from === me(s) && r.to === t && r.type === 'suspect') &&
      wolfSeen(s, t) < 0.25
      ? yes(0.8)
      : null;
  },
  'L-230': (s) => {
    const t = s.intent.target;
    return t !== undefined &&
      s.board.relations.some((r) => r.from === me(s) && r.to === t && r.type === 'defend') &&
      wolfSeen(s, t) >= 0.5
      ? yes(0.8)
      : null;
  },
  'L-231': (s) => {
    const [best] = rivalSeers(s);
    return best !== undefined && rivalSeers(s).length >= 2 ? yes(0.6, { target: best }) : null;
  },
  'L-232': (s) => (s.intent.target !== undefined && spokeToday(s, s.intent.target) ? yes(0.4) : null),
  'L-233': (s) =>
    s.board.results.some(
      (r) =>
        r.kind === 'medium' &&
        r.result === 'white' &&
        s.board.relations.some((x) => x.from === me(s) && x.to === r.target && x.type === 'suspect'),
    )
      ? yes(0.85)
      : null,
  'L-234': (s) => {
    const [mine] = suspects(s);
    const counts = new Map<PlayerId, number>();
    for (const r of relationsToday(s, 'suspect')) counts.set(r.to, (counts.get(r.to) ?? 0) + 1);
    return [...counts].some(([p, n]) => n >= 3 && p !== mine && p !== me(s)) ? yes(0.35) : null;
  },
  'L-235': (s) => ((s.board.stats[me(s)]?.opinionChanges ?? 0) >= 2 ? yes(0.5) : null),
  'L-236': (s) => (s.board.results.some((r) => r.day === s.board.day) ? yes(0.6) : null),
};

export const HOLD_JUDGES: Readonly<Record<string, Judge>> = {
  'L-237': () => yes(0.3),
  'L-238': (s) => (s.board.day <= 2 && claimantsOf(s, 'seer').length > 0 ? yes(0.5) : null),
  'L-239': (s) => (others(alivePlayers(s.board), s).every((p) => wolfSeen(s, p) < 0.35) ? yes(0.6) : null),
  'L-240': (s) =>
    s.you !== undefined && s.you !== me(s) && alive(s, s.you) ? yes(0.4, { target: s.you }) : null,
  'L-241': (s) => {
    const [a, b] = suspects(s);
    return a !== undefined && b !== undefined && wolfSeen(s, a) - wolfSeen(s, b) < 0.1
      ? yes(0.6, { target: a, target2: b })
      : null;
  },
  'L-242': () => yes(0.25),
  'L-243': (s) => (s.board.day <= 1 ? yes(0.8) : null),
  'L-244': (s) => (s.board.day >= 2 ? yes(0.3) : null),
};

/** 意見変更のセットが盤面に残す関係（疑いを下げた・上げた）。 */
export const STANCE_OF_SET: Readonly<Record<string, RelationType>> = {
  'L-229': 'defend',
  'L-230': 'suspect',
};
