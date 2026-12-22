import { teamOf } from '../../types';
import { claimantsOf, claimedRole, grays, roleOf, selfOf, suspects, wolfOf, yes } from './helpers';
import type { PlayerId } from '../../types';
import type { Judge, SituationInput } from './types';

/**
 * 自分だけが知っていて、まだ言っていないことか（人狼の仲間、名乗っていない霊能者の結果）。
 * 知っている前提の反応をすると正体が分かってしまう。
 */
const secret = (s: SituationInput, p: PlayerId) =>
  !s.board.results.some((r) => r.kind === 'medium' && r.target === p) &&
  (roleOf(s) === 'werewolf' || (roleOf(s) === 'medium' && claimedRole(s) !== 'medium'));

/** 朝の反応・処刑反応・勝敗・遺言（38セット。CPU-05）。GM が渡す出来事（SituationEvents）から判定する。 */
export const EVENT_JUDGES: Readonly<Record<string, Judge>> = {
  // ---- 朝の反応 ----
  'L-001': (s) => (s.board.day <= 1 ? yes(1) : null),
  'L-002': (s) => (s.board.day >= 2 ? yes(0.3) : null),
  'L-003': (s) => (s.events.peaceful && s.board.day >= 2 ? yes(0.9) : null),
  'L-004': (s) => (s.events.attacked !== undefined ? yes(0.6, { target: s.events.attacked }) : null),
  'L-005': (s) => {
    const a = s.events.attacked;
    return a !== undefined && claimantsOf(s, 'seer').includes(a) ? yes(0.9, { target: a }) : null;
  },
  'L-006': (s) => {
    const a = s.events.attacked;
    return a !== undefined && s.board.results.some((r) => r.target === a && r.result === 'white')
      ? yes(0.8, { target: a })
      : null;
  },
  'L-007': (s) => {
    const a = s.events.attacked;
    return a !== undefined &&
      s.board.relations.some((r) => r.from === selfOf(s) && r.to === a && r.type === 'suspect')
      ? yes(0.85, { target: a })
      : null;
  },
  'L-008': (s) => (s.events.finalDay ? yes(0.95) : null),
  'L-009': (s) =>
    s.events.executed !== undefined &&
    claimantsOf(s, 'medium').length > 0 &&
    !s.board.results.some((r) => r.kind === 'medium' && r.target === s.events.executed)
      ? yes(0.5)
      : null,
  'L-010': (s) => {
    const e = s.events.executed;
    if (e === undefined || wolfOf(s, e) < 0.99 || secret(s, e)) return null;
    const executedWolves = s.board.deaths.filter(
      (d) => d.cause === 'execute' && wolfOf(s, d.target) >= 0.99,
    ).length;
    return yes(0.9, { count: Math.max(1, executedWolves) });
  },
  'L-011': (s) => {
    const e = s.events.executed;
    if (e === undefined || e === selfOf(s) || secret(s, e)) return null;
    if (wolfOf(s, e) <= 0.01) return yes(0.85);
    return s.board.results.some((r) => r.kind === 'medium' && r.target === e && r.result === 'white')
      ? yes(0.7)
      : null;
  },
  'L-012': (s) => (s.board.deaths.length * 2 >= s.board.players.length ? yes(0.6) : null),
  'L-013': (s) => {
    const a = s.events.attacked;
    return a !== undefined && claimantsOf(s, 'knight').includes(a) ? yes(0.9, { target: a }) : null;
  },
  'L-014': (s) => {
    const a = s.events.attacked;
    return a !== undefined && claimantsOf(s, 'medium').includes(a) ? yes(0.9, { target: a }) : null;
  },

  // ---- 処刑反応 ----
  'L-270': (s) =>
    s.events.executed !== undefined && s.events.executed !== selfOf(s)
      ? yes(0.4, { target: s.events.executed })
      : null,
  'L-271': (s) => {
    const e = s.events.executed;
    return e !== undefined &&
      s.board.results.some((r) => r.kind === 'divine' && r.target === e && r.result === 'black')
      ? yes(0.8, { target: e })
      : null;
  },
  'L-272': (s) => (s.events.runoff ? yes(1) : null),
  'L-273': (s) => {
    const e = s.events.executed;
    return e !== undefined && e !== selfOf(s) && wolfOf(s, e) < 0.2 ? yes(0.7, { target: e }) : null;
  },
  'L-274': (s) => (s.events.beingExecuted || s.events.executed === selfOf(s) ? yes(1) : null),
  'L-275': (s) => (s.events.executed !== undefined ? yes(0.3) : null),
  'L-276': (s) =>
    s.events.executed !== undefined && s.events.executed !== selfOf(s) && wolfOf(s, s.events.executed) >= 0.99
      ? yes(0.9)
      : null,
  'L-277': (s) =>
    s.events.executed !== undefined &&
    s.events.executed !== selfOf(s) &&
    wolfOf(s, s.events.executed) <= 0.01 &&
    roleOf(s) !== 'werewolf'
      ? yes(0.85)
      : null,

  // ---- 勝敗 ----
  'L-290': (s) => (s.events.winner === 'village' && teamOf(roleOf(s)) === 'village' ? yes(1) : null),
  'L-291': (s) => (s.events.winner === 'village' ? yes(1) : null),
  'L-292': (s) => (s.events.winner === 'wolf' ? yes(1) : null),
  'L-293': (s) => (s.events.winner === 'wolf' && teamOf(roleOf(s)) === 'village' ? yes(1) : null),
  'L-294': (s) =>
    s.events.winner === 'village' && s.you !== undefined && s.you !== selfOf(s)
      ? yes(0.5, { target: s.you })
      : null,
  'L-295': (s) => (s.events.winner ? yes(0.3) : null),
  'L-296': (s) => (s.events.winner && roleOf(s) !== 'villager' ? yes(0.6, { role: roleOf(s) }) : null),
  'L-297': (s) =>
    s.events.winner && s.board.players.filter((p) => s.board.status[p]?.alive !== false).length <= 4
      ? yes(0.6)
      : null,

  // ---- 遺言 ----
  'L-262': (s) => {
    if (!s.events.beingExecuted || teamOf(roleOf(s)) !== 'village') return null;
    const [top] = suspects(s);
    return top !== undefined ? yes(0.6, { target: top }) : null;
  },
  'L-263': (s) => {
    if (!s.events.beingExecuted) return null;
    const last = s.board.results.filter((r) => r.kind === 'divine' && r.by === selfOf(s)).at(-1);
    return last ? yes(0.9, { target: last.target, color: last.result }) : null;
  },
  'L-264': (s) => (s.events.beingExecuted && roleOf(s) === 'werewolf' ? yes(0.8) : null),
  'L-265': (s) => (s.events.beingExecuted ? yes(0.9) : null),
  'L-266': (s) => (s.events.beingExecuted ? yes(0.3) : null),
  'L-267': (s) =>
    s.events.beingExecuted &&
    s.you !== undefined &&
    s.you !== selfOf(s) &&
    s.board.status[s.you]?.alive !== false
      ? yes(0.5, { target: s.you })
      : null,
  'L-268': (s) => (s.events.beingExecuted && teamOf(roleOf(s)) === 'village' ? yes(0.4) : null),
  'L-269': (s) =>
    s.events.beingExecuted &&
    s.board.votes.some((v) => v.day === s.board.day && v.target === selfOf(s)) &&
    grays(s).length >= 0
      ? yes(0.5)
      : null,
};
