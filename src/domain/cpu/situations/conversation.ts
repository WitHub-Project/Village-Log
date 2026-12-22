import { activeCos } from '../../board';
import { topLines } from '../../inference/lines';
import type { CpuLineCategory } from '../../content';
import type { PlayerId } from '../../types';
import type { QuestionTopic } from '../intent';
import {
  changedVoteYesterday,
  claimantsOf,
  claimedRole,
  claiming,
  evidenceOf,
  grays,
  isQuiet,
  publiclyWhite,
  relationsToday,
  roleOf,
  seen,
  selfOf,
  suspects,
  trusted,
  waitingMedium,
  waitingSeers,
  yes,
} from './helpers';
import type { Judge, SituationInput } from './types';

/**
 * 質問・回答・反論（63セット。CPU-09）。あなたや他の CPU から向けられた質問と疑い（relation の question・suspect）を手がかりにする。
 * CPU の質問はセットから話題が決まり（QUESTION_TOPICS）、名指しされた CPU はその話題に答える。
 */

/** 質問のセット → 話題。 */
export const QUESTION_TOPICS: Readonly<Record<string, QuestionTopic>> = {
  'L-125': 'vote',
  'L-126': 'suspect',
  'L-127': 'truth',
  'L-128': 'reason',
  'L-129': 'opinionChange',
  'L-130': 'divineReason',
  'L-131': 'lateCo',
  'L-132': 'defendReason',
  'L-133': 'accused',
  'L-134': 'suspect',
  'L-135': 'suspect',
  'L-136': 'voteChange',
  'L-137': 'line',
  'L-144': 'vote',
  'L-145': 'role',
  'L-146': 'reason',
  'L-147': 'truth',
  'L-151': 'suspect',
};

/** 相手を決めない問いかけ → 答えになる発言のカテゴリ（だれかが答える。UX-15）。 */
export const OPEN_QUESTIONS: Readonly<Record<string, CpuLineCategory>> = {
  'L-138': 'proposeProgress',
  'L-139': 'proposeProgress',
  'L-142': 'breakdownAnalysis',
  'L-143': 'suspect',
  'L-148': 'requestTarget',
  'L-152': 'lineAnalysis',
};

const target = (s: SituationInput) => s.intent.target;
const me = (s: SituationInput) => selfOf(s);
const wolfSeen = (s: SituationInput, p: PlayerId) => seen(s).result.wolf[p] ?? 0;
const topicIs = (s: SituationInput, topic: QuestionTopic) => s.intent.topic === topic;
const myLinePartner = (s: SituationInput): PlayerId | undefined => {
  const line = topLines(s.board, undefined, { includeDead: true }).find(
    (l) => l.a === me(s) || l.b === me(s),
  );
  return line ? (line.a === me(s) ? line.b : line.a) : undefined;
};
const blackedMeBy = (s: SituationInput): PlayerId | undefined =>
  s.board.results.find((r) => r.kind === 'divine' && r.target === me(s) && r.result === 'black')?.by;

export const QUESTION_JUDGES: Readonly<Record<string, Judge>> = {
  'L-125': (s) => (target(s) !== undefined && s.board.day >= 2 ? yes(0.4) : null),
  'L-126': (s) => (target(s) !== undefined ? yes(0.35) : null),
  'L-127': (s) =>
    target(s) !== undefined &&
    !claimantsOf(s, 'seer').includes(target(s)!) &&
    claimantsOf(s, 'seer').length >= 2
      ? yes(0.6)
      : null,
  'L-128': (s) => {
    const t = target(s);
    return t !== undefined && relationsToday(s, 'suspect').some((r) => r.from === t) ? yes(0.5) : null;
  },
  'L-129': (s) => {
    const t = target(s);
    return t !== undefined && (s.board.stats[t]?.opinionChanges ?? 0) >= 1 ? yes(0.7) : null;
  },
  'L-130': (s) => {
    const t = target(s);
    return t !== undefined && claimantsOf(s, 'seer').includes(t) && s.board.results.some((r) => r.by === t)
      ? yes(0.6)
      : null;
  },
  'L-131': (s) => {
    const t = target(s);
    // 名乗ったその日だけ聞く
    return t !== undefined &&
      activeCos(s.board).some((c) => c.by === t && c.day >= 2 && c.day === s.board.day)
      ? yes(0.75)
      : null;
  },
  'L-132': (s) => {
    const t = target(s);
    const d =
      t !== undefined
        ? s.board.relations.filter((r) => r.from === t && r.type === 'defend' && r.to !== me(s)).at(-1)
        : undefined;
    return d ? yes(0.6, { target2: d.to }) : null;
  },
  'L-133': (s) => {
    const t = target(s);
    return t !== undefined &&
      trusted(s).some((r) => r.target === t && r.result === 'black') &&
      !relationsToday(s, 'object').some((r) => r.from === t)
      ? yes(0.85)
      : null;
  },
  'L-134': (s) => {
    const t = target(s);
    return t !== undefined && s.board.results.some((r) => r.target === t && r.result === 'white')
      ? yes(0.55)
      : null;
  },
  'L-135': (s) => {
    const t = target(s);
    return t !== undefined && isQuiet(s, t) ? yes(0.7) : null;
  },
  'L-136': (s) => {
    const t = target(s);
    return t !== undefined && changedVoteYesterday(s, t) ? yes(0.75) : null;
  },
  'L-137': (s) => {
    const t = target(s);
    if (t === undefined) return null;
    const line = topLines(s.board, undefined, { includeDead: false }).find(
      (l) => (l.a === t || l.b === t) && l.a !== me(s) && l.b !== me(s),
    );
    return line ? yes(0.55, { target2: line.a === t ? line.b : line.a }) : null;
  },
  'L-138': (s) => (s.board.day >= 2 ? yes(0.2) : null),
  'L-139': (s) => (grays(s).length >= 3 ? yes(0.2) : null),
  'L-140': (s) => (waitingMedium(s) ? yes(0.6) : null),
  'L-141': (s) => (s.board.day >= 2 && waitingSeers(s).length > 0 ? yes(0.45) : null),
  'L-142': (s) =>
    s.board.day >= 3 && Object.values(s.view.truth.result.madman).some((m) => m > 0) ? yes(0.3) : null,
  'L-143': (s) => (s.events.finalDay ? yes(0.8) : null),
  'L-144': (s) => (target(s) !== undefined && target(s) === s.you && s.board.day >= 2 ? yes(0.5) : null),
  'L-145': (s) => {
    const t = target(s);
    return t !== undefined &&
      t === s.you &&
      !activeCos(s.board).some((c) => c.by === t) &&
      !s.board.nonCo.some((n) => n.by === t)
      ? yes(0.5)
      : null;
  },
  'L-146': (s) => {
    const t = target(s);
    return t !== undefined && t === s.you && relationsToday(s, 'suspect').some((r) => r.from === t)
      ? yes(0.6)
      : null;
  },
  'L-147': (s) =>
    target(s) !== undefined && target(s) === s.you && claimantsOf(s, 'seer').length >= 2 ? yes(0.6) : null,
  'L-148': (s) => (claimedRole(s) === 'seer' ? yes(0.4) : null),
  // 自分を疑った本人に聞く
  'L-149': (s) =>
    relationsToday(s, 'suspect').some((r) => r.to === me(s) && r.from === target(s)) ? yes(0.6) : null,
  'L-150': (s) => (s.events.attacked !== undefined && roleOf(s) !== 'knight' ? yes(0.3) : null),
  'L-151': (s) => {
    const t = target(s);
    return t !== undefined && publiclyWhite(s, t) && seen(s).result.count > 0 && wolfSeen(s, t) <= 1e-9
      ? yes(0.7)
      : null;
  },
  'L-152': (s) => {
    const t = target(s);
    return trusted(s).some((r) => r.target === t && r.result === 'black') ? yes(0.5) : null;
  },
};

export const ANSWER_JUDGES: Readonly<Record<string, Judge>> = {
  'L-153': (s) => {
    const [top] = suspects(s);
    return topicIs(s, 'vote') && top !== undefined ? yes(0.9, { target2: top }) : null;
  },
  'L-154': (s) => {
    const [top] = suspects(s);
    return topicIs(s, 'suspect') && top !== undefined ? yes(0.9, { target2: top }) : null;
  },
  'L-155': (s) => {
    if (!topicIs(s, 'truth') || claimedRole(s) === 'seer') return null;
    const truth = seen(s).claimTruth.seer;
    const best = claimantsOf(s, 'seer')
      .filter((p) => p !== me(s))
      .sort((a, b) => (truth[b] ?? 0) - (truth[a] ?? 0))[0];
    return best !== undefined ? yes(0.9, { target2: best }) : null;
  },
  'L-156': (s) => (topicIs(s, 'reason') ? yes(0.8) : null),
  'L-157': (s) => {
    const [top] = suspects(s);
    return yes(top === undefined || wolfSeen(s, top) < 0.3 ? 0.35 : 0.2);
  },
  'L-158': (s) =>
    (topicIs(s, 'role') || topicIs(s, 'result')) &&
    claimedRole(s) === undefined &&
    ['villager', 'werewolf', 'madman'].includes(roleOf(s))
      ? yes(0.9)
      : null,
  'L-159': (s) =>
    (topicIs(s, 'role') || topicIs(s, 'result')) &&
    claimedRole(s) === undefined &&
    ['seer', 'medium', 'knight'].includes(roleOf(s))
      ? yes(0.9)
      : null,
  'L-160': (s) => (topicIs(s, 'divineReason') && claimedRole(s) === 'seer' ? yes(0.9) : null),
  'L-161': (s) =>
    topicIs(s, 'lateCo') && activeCos(s.board).some((c) => c.by === me(s) && c.day >= 2) ? yes(0.9) : null,
  'L-162': (s) => (topicIs(s, 'opinionChange') ? yes(0.9) : null),
  'L-163': (s) => {
    if (!topicIs(s, 'defendReason')) return null;
    const d = s.board.relations.filter((r) => r.from === me(s) && r.type === 'defend').at(-1);
    return d ? yes(0.9, { target2: d.to }) : null;
  },
  'L-164': (s) => (topicIs(s, 'voteChange') ? yes(0.9) : null),
  'L-165': (s) => {
    const partner = myLinePartner(s);
    return topicIs(s, 'line') && partner !== undefined ? yes(0.9, { target2: partner }) : null;
  },
  // 「わたしの考えはこうです」だけでは答えにならないので弱め
  'L-166': (s) => (target(s) !== undefined && target(s) === s.you ? yes(0.15) : null),
  'L-167': (s) => (target(s) !== undefined && target(s) === s.you ? yes(0.25) : null),
  'L-168': (s) => {
    const t = target(s);
    return t !== undefined &&
      t === s.you &&
      !claiming(s) &&
      relationsToday(s, 'suspect').some((r) => r.from === t && r.to === me(s))
      ? yes(0.7)
      : null;
  },
  'L-169': (s) => {
    const t = target(s);
    return t !== undefined &&
      relationsToday(s, 'object').some((r) => r.from === t && r.to === me(s)) &&
      wolfSeen(s, t) < 0.3
      ? yes(0.6)
      : null;
  },
  'L-170': (s) => {
    const t = target(s);
    return t !== undefined &&
      relationsToday(s, 'object').some((r) => r.from === t && r.to === me(s)) &&
      wolfSeen(s, t) >= 0.3
      ? yes(0.6)
      : null;
  },
  'L-171': (s) => (topicIs(s, 'result') && claimedRole(s) === 'medium' ? yes(0.9) : null),
  'L-172': (s) => (topicIs(s, 'result') && claimedRole(s) === 'seer' ? yes(0.9) : null),
};

/** 黒を出されたことへの反論では、黒の話と関係のない言い返しを選ばない。 */
const notAccused =
  (judge: Judge): Judge =>
  (s) =>
    topicIs(s, 'accused') ? null : judge(s);

const OTHER_OBJECTIONS: Readonly<Record<string, Judge>> = {
  'L-111': (s) => (isQuiet(s, me(s)) ? yes(0.7) : null),
  'L-112': (s) => ((s.board.stats[me(s)]?.opinionChanges ?? 0) >= 1 ? yes(0.7) : null),
  'L-115': (s) => {
    const partner = myLinePartner(s);
    return partner !== undefined && partner !== target(s) ? yes(0.5, { target2: partner }) : null;
  },
  'L-116': (s) => (changedVoteYesterday(s, me(s)) ? yes(0.75) : null),
  'L-117': (s) => (evidenceOf(s, me(s), 'unexplainedFlip') ? yes(0.6) : null),
  'L-121': (s) => (target(s) !== undefined && target(s) === s.you ? yes(0.75) : null),
  'L-123': (s) => (s.board.results.some((r) => r.target === me(s) && r.result === 'white') ? yes(0.8) : null),
  'L-124': (s) => ((seen(s).players[me(s)]?.evidence.length ?? 0) === 0 ? yes(0.5) : null),
};

export const OBJECT_JUDGES: Readonly<Record<string, Judge>> = {
  'L-110': (s) => (claiming(s) ? null : yes(0.3)),
  'L-113': (s) => {
    const by = blackedMeBy(s);
    return by !== undefined && roleOf(s) !== 'werewolf' && !claiming(s) ? yes(0.95, { target: by }) : null;
  },
  'L-114': (s) => {
    const by = blackedMeBy(s);
    return by !== undefined && !claiming(s) ? yes(0.95, { target: by }) : null;
  },
  'L-118': (s) => (claimedRole(s) === 'seer' ? yes(0.85) : null),
  'L-119': (s) => (claimedRole(s) === 'medium' ? yes(0.85) : null),
  'L-120': (s) => (claimedRole(s) === 'knight' ? yes(0.85) : null),
  'L-122': (s) =>
    !claiming(s) &&
    new Set(
      relationsToday(s, 'suspect')
        .filter((r) => r.to === me(s))
        .map((r) => r.from),
    ).size >= 3
      ? yes(0.8)
      : null,
  ...Object.fromEntries(Object.entries(OTHER_OBJECTIONS).map(([id, judge]) => [id, notAccused(judge)])),
};
