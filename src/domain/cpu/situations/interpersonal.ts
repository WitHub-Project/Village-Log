import { activeCos } from '../../board';
import { topLines } from '../../inference/lines';
import type { wolfOf } from './helpers';
import {
  blacks,
  claimantsOf,
  claimedRole,
  evidenceOf,
  relationsToday,
  roleOf,
  seen,
  selfOf,
  suspects,
  yes,
} from './helpers';
import type { Judge, SituationInput } from './types';

/** 疑い・庇い・同調（53セット。CPU-08）。疑いの理由は見立ての根拠（INF-05 の特徴）から選ぶ。 */

const target = (s: SituationInput) => s.intent.target;
const seenWolf = (s: SituationInput, p: Parameters<typeof wolfOf>[1]) => seen(s).result.wolf[p] ?? 0;
/** 根拠があれば、回数に応じた強さ。 */
const byEvidence =
  (feature: string, base = 0.7) =>
  (s: SituationInput) => {
    const t = target(s);
    const e = t !== undefined ? evidenceOf(s, t, feature) : undefined;
    return e ? yes(Math.min(1, base + 0.05 * e.count)) : null;
  };

export const SUSPECT_JUDGES: Readonly<Record<string, Judge>> = {
  'L-057': byEvidence('quiet'),
  'L-058': (s) => {
    const t = target(s);
    return t !== undefined && (s.board.stats[t]?.opinionChanges ?? 0) >= 2 ? yes(0.75) : null;
  },
  'L-059': byEvidence('defendedBlack', 0.85),
  'L-060': byEvidence('lateVoteChange', 0.8),
  'L-061': byEvidence('followerOnly'),
  'L-062': byEvidence('unexplainedFlip', 0.72),
  'L-063': (s) => {
    const t = target(s);
    return t !== undefined && (seen(s).players[t]?.evidence.length ?? 0) === 0 ? yes(0.3) : null;
  },
  'L-064': (s) => {
    const t = target(s);
    if (t === undefined) return null;
    const attacked = new Set(s.board.deaths.filter((d) => d.cause === 'attack').map((d) => d.target));
    return s.board.relations.some((r) => r.from === t && r.type === 'suspect' && attacked.has(r.to))
      ? yes(0.65)
      : null;
  },
  'L-065': (s) => {
    const t = target(s);
    if (t === undefined) return null;
    const line = topLines(s.board, undefined, { includeDead: false }).find(
      (l) => (l.a === t || l.b === t) && l.a !== selfOf(s) && l.b !== selfOf(s),
    );
    return line ? yes(0.6, { target2: line.a === t ? line.b : line.a }) : null;
  },
  'L-066': (s) => {
    const t = target(s);
    return t !== undefined && claimedRole(s) === 'seer' && claimantsOf(s, 'seer').includes(t)
      ? yes(0.95)
      : null;
  },
  'L-067': (s) => {
    const t = target(s);
    return t !== undefined && claimedRole(s) === 'medium' && claimantsOf(s, 'medium').includes(t)
      ? yes(0.95)
      : null;
  },
  'L-068': (s) => {
    const t = target(s);
    return t !== undefined &&
      s.board.relations.some((r) => r.from === t && r.to === selfOf(s) && r.type === 'suspect')
      ? yes(0.7)
      : null;
  },
  'L-069': (s) => {
    const t = target(s);
    if (t === undefined) return null;
    const st = s.board.stats[t];
    return st && st.talks >= 3 && st.mentions === 0 ? yes(0.5) : null;
  },
  'L-070': (s) => {
    const t = target(s);
    return t !== undefined &&
      s.board.results.some((r) => r.kind === 'divine' && r.target === t && r.result === 'white')
      ? yes(0.6)
      : null;
  },
  'L-071': (s) => {
    const t = target(s);
    if (t === undefined) return null;
    const today = s.board.relations.filter((x) => x.from === t && x.day === s.board.day).length;
    const before = s.board.relations.filter((x) => x.from === t && x.day < s.board.day).length;
    return s.board.day >= 2 && today >= 3 && today > 2 * Math.max(1, before / (s.board.day - 1))
      ? yes(0.55)
      : null;
  },
  'L-072': (s) => {
    const t = target(s);
    if (t === undefined) return null;
    const days = [...new Set(s.board.votes.filter((v) => v.by === t && !v.runoff).map((v) => v.day))];
    if (days.length < 2) return null;
    const voteOf = (p: typeof t, d: number) =>
      s.board.votes.find((v) => v.by === p && v.day === d && !v.runoff)?.target;
    const twin = s.board.players.find(
      (p) =>
        p !== t &&
        p !== selfOf(s) &&
        days.every((d) => voteOf(p, d) !== undefined && voteOf(p, d) === voteOf(t, d)),
    );
    return twin !== undefined ? yes(0.65, { target2: twin }) : null;
  },
  'L-073': (s) => {
    const t = target(s);
    const seers = new Set(claimantsOf(s, 'seer'));
    return t !== undefined &&
      s.board.relations.some((r) => r.from === t && r.type === 'question' && seers.has(r.to))
      ? yes(0.5)
      : null;
  },
  'L-074': (s) => {
    const t = target(s);
    const knights = new Set(claimantsOf(s, 'knight'));
    return t !== undefined && s.board.relations.some((r) => r.from === t && knights.has(r.to))
      ? yes(0.5)
      : null;
  },
  'L-075': (s) => (s.events.finalDay && target(s) !== undefined ? yes(0.9) : null),
  'L-076': byEvidence('lineWithBlack', 0.7),
  'L-077': (s) => {
    const t = target(s);
    return t !== undefined && seenWolf(s, t) < 0.5 ? yes(0.4) : null;
  },
  'L-078': (s) => {
    const t = target(s);
    return t !== undefined && seenWolf(s, t) >= 0.6 ? yes(0.6) : null;
  },
  'L-079': (s) => (target(s) !== undefined && target(s) === s.you ? yes(0.8) : null),
  'L-080': (s) => {
    const t = target(s);
    return t !== undefined && activeCos(s.board, 'seer').some((c) => c.by === t && c.day >= 2)
      ? yes(0.75)
      : null;
  },
  'L-081': (s) => {
    const t = target(s);
    if (t === undefined) return null;
    const results = s.board.results.filter((r) => r.by === t);
    const truth = seen(s).claimTruth.seer[t] ?? seen(s).claimTruth.medium[t];
    return results.length >= 2 && truth !== undefined && truth < 0.4 ? yes(0.7) : null;
  },
  'L-082': (s) => {
    const t = target(s);
    if (t === undefined) return null;
    const asked = s.board.relations.some((r) => r.to === t && r.type === 'question' && r.day === s.board.day);
    const answered = s.board.relations.some(
      (r) => r.from === t && r.type === 'answer' && r.day === s.board.day,
    );
    return asked && !answered ? yes(0.75) : null;
  },
  'L-083': (s) => {
    const t = target(s);
    if (t === undefined) return null;
    const today = s.board.declarations.filter((d) => d.day === s.board.day);
    return today[0]?.by === t && s.board.day >= 2 ? yes(0.5) : null;
  },
  'L-084': (s) => {
    const t = target(s);
    if (t === undefined) return null;
    const st = s.board.stats[t];
    return st && st.talks >= 2 && !s.board.relations.some((r) => r.from === t && r.type === 'suspect')
      ? yes(0.55)
      : null;
  },
  'L-085': (s) => {
    const t = target(s);
    if (t === undefined || s.board.day < 3) return null;
    const most = Math.max(...s.board.players.map((p) => s.board.stats[p]?.mentioned ?? 0));
    return (s.board.stats[t]?.mentioned ?? 0) >= most && most >= 3 ? yes(0.5) : null;
  },
  'L-086': (s) => {
    const t = target(s);
    if (t === undefined) return null;
    const black = s.board.results.filter((r) => r.result === 'black');
    return black.some(
      (b) =>
        s.board.relations.some(
          (r) => r.from === t && r.to === b.target && r.type === 'suspect' && r.day >= b.day,
        ) &&
        !s.board.relations.some(
          (r) => r.from === t && r.to === b.target && r.type === 'suspect' && r.day < b.day,
        ),
    )
      ? yes(0.6)
      : null;
  },
  'L-087': (s) => {
    const [a, b] = suspects(s);
    return a !== undefined && b !== undefined && a === target(s) && seenWolf(s, a) - seenWolf(s, b) < 0.1
      ? yes(0.6, { target2: b })
      : null;
  },
};

export const DEFEND_JUDGES: Readonly<Record<string, Judge>> = {
  'L-088': (s) => {
    const t = target(s);
    return t !== undefined &&
      s.board.results.some(
        (r) => r.by === selfOf(s) && r.target === t && r.kind === 'divine' && r.result === 'white',
      )
      ? yes(0.95)
      : null;
  },
  'L-089': (s) => {
    const t = target(s);
    return t !== undefined && seenWolf(s, t) <= 0.2 && (seen(s).players[t]?.evidence.length ?? 0) === 0
      ? yes(0.5)
      : null;
  },
  'L-090': (s) => {
    const t = target(s);
    return t !== undefined && relationsToday(s, 'suspect').filter((r) => r.to === t).length >= 2
      ? yes(0.7)
      : null;
  },
  'L-091': (s) => (s.board.day >= 2 && target(s) !== undefined ? yes(0.25) : null),
  'L-092': (s) => (s.board.day <= 1 && target(s) !== undefined ? yes(0.6) : null),
  'L-093': (s) => {
    const t = target(s);
    const [mine] = suspects(s);
    return t !== undefined &&
      mine !== undefined &&
      s.board.relations.some((r) => r.from === t && r.to === mine && r.type === 'suspect')
      ? yes(0.55)
      : null;
  },
  'L-094': (s) => {
    const t = target(s);
    return t !== undefined &&
      s.board.results.some((r) => r.kind === 'medium' && r.target === t && r.result === 'white') &&
      s.board.relations.some((r) => r.from === selfOf(s) && r.to === t && r.type === 'suspect')
      ? yes(0.9)
      : null;
  },
  'L-095': (s) => {
    const t = target(s);
    return t !== undefined &&
      s.board.relations.some((r) => r.from === t && r.to === selfOf(s) && r.type === 'defend')
      ? yes(0.8)
      : null;
  },
  'L-096': (s) => {
    const t = target(s);
    return t !== undefined && (s.view.knowledge.wolfMates ?? []).includes(t) ? yes(0.7) : null;
  },
  'L-097': (s) => {
    const t = target(s);
    return t !== undefined &&
      roleOf(s) !== 'seer' &&
      s.board.results.some((r) => r.by === selfOf(s) && r.target === t && r.result === 'white')
      ? yes(0.9)
      : null;
  },
  'L-098': (s) => {
    // 人狼でないと分かっている人（狂人はありうる）を進行役として
    const t = target(s);
    return t !== undefined && seen(s).result.count > 0 && (seen(s).result.wolf[t] ?? 1) <= 1e-9
      ? yes(0.6)
      : null;
  },
  'L-099': (s) => {
    const t = target(s);
    return t !== undefined && evidenceOf(s, t, 'unexplainedFlip') && seenWolf(s, t) <= 0.4 ? yes(0.7) : null;
  },
};

export const AGREE_JUDGES: Readonly<Record<string, Judge>> = {
  'L-100': (s) => (target(s) !== undefined ? yes(0.4) : null),
  'L-101': (s) => (s.intent.target2 !== undefined ? yes(0.6) : null),
  // 直前の進行の提案に賛成する
  'L-102': (s) => (s.cue?.act === 'proposeProgress' ? yes(0.5) : null),
  'L-103': (s) => {
    const t2 = s.intent.target2;
    return t2 !== undefined &&
      s.board.declarations.some((d) => d.day === s.board.day && d.by === target(s) && d.target === t2)
      ? yes(0.8)
      : null;
  },
  'L-104': (s) => {
    // 直前の人が信じると言った占い師（「わたしも〇〇さんを」）
    if (s.cue?.about !== undefined)
      return s.cue.about !== selfOf(s) && (s.view.truth.claimTruth.seer[s.cue.about] ?? 0) >= 0.5
        ? yes(0.7, { target: s.cue.about })
        : null;
    const t = target(s);
    return t !== undefined && (s.view.truth.claimTruth.seer[t] ?? 0) >= 0.6 ? yes(0.7) : null;
  },
  'L-105': () => yes(0.15),
  'L-106': (s) => (s.cue?.act === 'summarize' ? yes(0.5) : null),
  'L-107': (s) => (target(s) !== undefined && target(s) === s.you ? yes(0.75) : null),
  'L-108': (s) => {
    const t2 = s.intent.target2;
    return t2 !== undefined &&
      claimantsOf(s, 'seer').length > 0 &&
      !blacks(s).includes(t2) &&
      !s.board.results.some((r) => r.target === t2)
      ? yes(0.45)
      : null;
  },
  'L-109': (s) => {
    const t2 = s.intent.target2;
    // 自分ではあまり疑っていない人への疑いに乗る
    return t2 !== undefined && seenWolf(s, t2) < 0.3 ? yes(0.5) : null;
  },
};
