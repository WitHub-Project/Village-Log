import { topLines } from '../../inference/lines';
import type { PlayerId } from '../../types';
import {
  claimantsOf,
  declarationsToday,
  grays,
  isQuiet,
  publiclyWhite,
  seen,
  selfOf,
  suspects,
  trusted,
  yes,
} from './helpers';
import type { Judge, SituationInput } from './types';

/** 話すときに使う見立てでの人狼度（人狼は、仲間を知らない村人として話す）。 */
const wolfOf = (s: SituationInput, p: PlayerId): number => seen(s).result.wolf[p] ?? 0;
const alive = (s: SituationInput, p: PlayerId) => s.board.status[p]?.alive !== false;

/** 投票宣言・進行提案・占い先希望（28セット。CPU-07）。 */
export const PROGRESS_JUDGES: Readonly<Record<string, Judge>> = {
  // ---- 投票宣言（{対象} は投票先）----
  'L-047': (s) => (s.intent.target !== undefined ? yes(0.4) : null),
  'L-048': (s) => {
    const [a, b] = suspects(s);
    return a !== undefined && b !== undefined && Math.abs(wolfOf(s, a) - wolfOf(s, b)) < 0.1
      ? yes(0.6)
      : null;
  },
  'L-049': (s) => {
    const t = s.intent.target;
    return t !== undefined &&
      trusted(s).some((r) => r.kind === 'divine' && r.target === t && r.result === 'black')
      ? yes(0.9)
      : null;
  },
  'L-050': (s) => {
    const t = s.intent.target;
    if (t === undefined) return null;
    const counts = [...declarationsToday(s).values()].filter((x) => x === t).length;
    return counts >= 2 ? yes(0.7) : null;
  },
  'L-051': (s) => {
    const before = declarationsToday(s).get(selfOf(s));
    return before !== undefined && s.intent.target !== undefined && before !== s.intent.target
      ? yes(0.95)
      : null;
  },
  'L-052': (s) => (s.board.phase === 'runoff' || s.events.runoff ? yes(1) : null),
  'L-053': (s) => (s.events.finalDay ? yes(0.9) : null),
  'L-054': (s) => (s.intent.target !== undefined && grays(s).includes(s.intent.target) ? yes(0.5) : null),
  'L-055': (s) => {
    const t = s.intent.target;
    if (t === undefined) return null;
    return (['seer', 'medium'] as const).some(
      (r) => claimantsOf(s, r).length >= 2 && claimantsOf(s, r).includes(t),
    )
      ? yes(0.6)
      : null;
  },
  // 自分の白先が疑われているときだけ（投票先そのものは言わないので弱め）
  'L-056': (s) => {
    const white = s.board.results.find(
      (r) =>
        r.kind === 'divine' &&
        r.by === selfOf(s) &&
        r.result === 'white' &&
        s.board.status[r.target]?.alive !== false &&
        s.board.relations.some((x) => x.to === r.target && x.type === 'suspect' && x.day === s.board.day),
    );
    return white ? yes(0.35, { target: white.target }) : null;
  },

  // ---- 進行提案 ----
  'L-173': (s) =>
    grays(s).length >= 3 &&
    !trusted(s).some((r) => r.result === 'black' && s.board.status[r.target]?.alive !== false)
      ? yes(0.6)
      : null,
  'L-174': (s) => {
    const [top] = suspects(s);
    return top !== undefined && wolfOf(s, top) >= 0.5 ? yes(0.7, { target: top }) : null;
  },
  'L-175': (s) => {
    const role = (['seer', 'medium'] as const).find(
      (r) => claimantsOf(s, r).filter((p) => alive(s, p)).length >= 2,
    );
    return role ? yes(0.6, { role }) : null;
  },
  'L-176': (s) => {
    const seers = claimantsOf(s, 'seer').filter((p) => p !== selfOf(s));
    return seers.some((p) =>
      s.board.relations.some((r) => r.to === p && r.type === 'suspect' && r.day === s.board.day),
    )
      ? yes(0.4)
      : null;
  },
  'L-177': (s) => (s.board.day <= 1 ? yes(0.4) : null),
  'L-178': () => yes(0.2),
  'L-179': (s) => (s.board.votes.some((v) => v.runoff) || s.events.runoff ? yes(0.5) : null),
  'L-180': (s) => {
    // 白（公開の結果で人狼でないと分かっている人。狂人はありうる）
    const white = s.board.players.find(
      (p) =>
        p !== selfOf(s) &&
        alive(s, p) &&
        publiclyWhite(s, p) &&
        seen(s).result.count > 0 &&
        wolfOf(s, p) <= 0.01,
    );
    return white !== undefined ? yes(0.5, { target: white }) : null;
  },
  'L-181': (s) => {
    const [a, b] = suspects(s);
    return a !== undefined && b !== undefined && wolfOf(s, b) >= 0.3
      ? yes(0.6, { target: a, target2: b })
      : null;
  },
  'L-182': (s) => (claimantsOf(s, 'seer').some((p) => alive(s, p)) ? yes(0.3) : null),
  'L-183': (s) => (claimantsOf(s, 'knight').length === 0 ? yes(0.2) : null),
  'L-184': (s) =>
    s.board.relations.filter((r) => r.day === s.board.day && r.type === 'suspect').length >= 6
      ? yes(0.5)
      : null,

  // ---- 占い先希望 ----
  'L-195': (s) => {
    const [top] = suspects(s).filter((p) => grays(s).includes(p));
    return top !== undefined ? yes(0.6, { target: top }) : null;
  },
  'L-196': (s) => {
    const quiet = grays(s).find((p) => isQuiet(s, p));
    return quiet !== undefined ? yes(0.7, { target: quiet }) : null;
  },
  'L-197': (s) =>
    s.board.relations.some((r) => r.to === selfOf(s) && r.type === 'suspect' && r.day === s.board.day)
      ? yes(0.8)
      : null,
  'L-198': (s) => {
    for (const seer of claimantsOf(s, 'seer')) {
      if (seer === selfOf(s)) continue;
      const white = s.board.results.find(
        (r) =>
          r.kind === 'divine' &&
          r.by === seer &&
          r.result === 'white' &&
          s.board.status[r.target]?.alive !== false,
      );
      if (white && claimantsOf(s, 'seer').length >= 2)
        return yes(0.7, { target: seer, target2: white.target });
    }
    return null;
  },
  'L-199': (s) => {
    const [line] = topLines(s.board, undefined, { includeDead: false }).filter(
      (l) => l.a !== selfOf(s) && l.b !== selfOf(s),
    );
    return line ? yes(0.6, { target: line.a, target2: line.b }) : null;
  },
  'L-200': () => yes(0.3),
};
