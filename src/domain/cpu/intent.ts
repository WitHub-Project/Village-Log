import { activeCos, alivePlayers, isAlive, resultsBy, type Board, type ResultRecord } from '../board';
import type { CpuLineCategory, UtteranceCategory } from '../content';
import { pick, weightedIndex } from '../gm/rng';
import type { Ballot } from '../rules/progress';
import type { ClaimableRole, Color, PlayerId } from '../types';
import { utteranceCategoryOf } from '../utterance/categories';
import { believedResults } from './belief';
import { canAsk, EMPTY_CONVERSATION, isQuietNow, type Conversation } from './conversation';
import { profileOf } from './difficulty';
import {
  argmax,
  chooseCo,
  chooseVote,
  coversMate,
  fakeDivine,
  isThreatened,
  temperOf,
  type PolicyContext,
} from './policy';
import type { Topic } from './temperament';

/**
 * 発言の意図（設計 7.3 の CpuIntent、仕様 6.5。CPU-03・UX-15）。何を言うか・誰に言うかを決める。
 * 話す人を選ぶのは talk.ts。ここは1体の CPU の「言うべきこと」（dueIntent）・「返事」（replyIntent）・
 * 「自分から出す話題」（openIntent）を作る。
 */
export interface CpuIntent {
  readonly self: PlayerId;
  /** 必ず話す（CO・結果報告・名指しへの回答）。 */
  readonly mustSpeak: boolean;
  /** セリフのカテゴリ（CPU-04 で状況タグを選ぶ）。 */
  readonly category: CpuLineCategory;
  /** 盤面に記録するときの発言の分類（カテゴリの既定。状況タグが決まったら上書きする）。 */
  readonly utterance: UtteranceCategory;
  /** 話しかける相手か、話題にする人。 */
  readonly target?: PlayerId;
  readonly target2?: PlayerId;
  /** CO する役職（category が roleCo のとき）。 */
  readonly claimRole?: ClaimableRole;
  /** 報告する結果（category が resultReport のとき）。 */
  readonly result?: { readonly kind: 'divine' | 'medium'; readonly target: PlayerId; readonly color: Color };
  /** 投票先（投票の段階、または投票宣言のとき）。 */
  readonly voteFor?: PlayerId;
  /** 答える質問の話題（category が answer のとき。わからなければなし）。 */
  readonly topic?: QuestionTopic;
  /** 返事のとき、何への返事か。 */
  readonly reply?: Addressed;
  /** この中のセットだけから選ぶ（直前の発言に合う形が決まっているとき）。 */
  readonly prefer?: readonly string[];
  /** prefer のどれも当てはまらないときに使うセット（なければ話さない）。 */
  readonly force?: string;
  /** あると、きょう自分がもう言ったセットは使わない。force も言っていたら、代わりにこのセットを使う。 */
  readonly spare?: string;
  /** 使わないセット（言われていないことへの言い訳など）。 */
  readonly avoid?: readonly string[];
}

/** 質問の話題（CPU の質問はセットから決まる。あなたの質問は分からないことがある）。 */
export type QuestionTopic =
  | 'vote'
  | 'suspect'
  | 'truth'
  | 'reason'
  | 'opinionChange'
  | 'divineReason'
  | 'lateCo'
  | 'defendReason'
  | 'voteChange'
  | 'line'
  | 'role'
  | 'result'
  /** 黒を出されたことへの反論を求める質問。 */
  | 'accused';

/** 自分に向けられ、まだ返していないこと（質問・疑い・黒の結果・反論・庇い）。 */
export interface Addressed {
  readonly from: PlayerId;
  readonly kind: 'question' | 'suspect' | 'black' | 'object' | 'defend';
  readonly topic?: QuestionTopic;
  /** 言われたセット（疑いの理由に合う返事を選ぶ）。 */
  readonly setId?: string;
}

export interface DueInput {
  /** 騙りの方針（planFakeClaims）。 */
  readonly fakeAs?: ClaimableRole | null;
  /** 騙る前に様子を見るか（waitsToFake）。 */
  readonly waits?: boolean;
  /** その日の何ラウンド目か（1から）。 */
  readonly round?: number;
  /** その日の宣言・票（流れを読む）。 */
  readonly ballots?: readonly Ballot[];
}

export interface OpenInput {
  /** その日の何ラウンド目か（1から）。 */
  readonly round: number;
  /** 議論の最後のラウンドか（投票宣言をする）。 */
  readonly lastRound?: boolean;
  /** その日の宣言・票（流れを読む）。 */
  readonly ballots?: readonly Ballot[];
  /** あなた（CPU から質問することがある）。 */
  readonly you?: PlayerId;
  /** 人狼陣営が数で上回った（パワープレイの場面）。 */
  readonly powerPlay?: boolean;
  /** きょうここまでの会話の流れ。 */
  readonly conversation?: Conversation;
}

/** 今日これだけの人に疑われたら、吊られそうとみなす（生きている人の割合。3人以上。ADR 0024）。 */
const PRESSURE = 1 / 3;

function intent(
  ctx: PolicyContext,
  category: CpuLineCategory,
  extra: Partial<Omit<CpuIntent, 'self' | 'category' | 'utterance'>> = {},
): CpuIntent {
  return {
    self: ctx.view.self,
    mustSpeak: false,
    category,
    utterance: utteranceCategoryOf(category, ''),
    ...extra,
  };
}

/** 報告していない本当の結果（占い師・霊能者は CO 済みのときだけ）。 */
function unreportedResult(ctx: PolicyContext, claiming?: ClaimableRole): CpuIntent['result'] | undefined {
  const self = ctx.view.self;
  const role = ctx.view.knowledge.role;
  if (role !== 'seer' && role !== 'medium') return undefined;
  if (claiming !== role && !activeCos(ctx.board, role).some((c) => c.by === self)) return undefined;
  const reported = new Set(resultsBy(ctx.board, self).map((r) => `${r.kind}:${r.target}`));
  for (const r of ctx.view.knowledge.privateResults)
    if ((r.kind === 'divine' || r.kind === 'medium') && !reported.has(`${r.kind}:${r.target}`))
      return { kind: r.kind, target: r.target, color: r.result };
  return undefined;
}

/** まだ言っていない昨夜の護衛先（騎士で CO 済みのとき）。セリフは「昨夜は」なので、前の日までの分は言わない。 */
function unreportedGuard(ctx: PolicyContext): PlayerId | undefined {
  const self = ctx.view.self;
  if (ctx.view.knowledge.role !== 'knight') return undefined;
  if (!activeCos(ctx.board, 'knight').some((c) => c.by === self)) return undefined;
  const { day, guardClaims } = ctx.board;
  if (guardClaims.some((g) => g.by === self && g.day === day)) return undefined;
  const last = ctx.view.knowledge.privateResults.find((r) => r.kind === 'guard' && r.day === day);
  return last?.kind === 'guard' ? last.target : undefined;
}

/** 騙りの結果を今日まだ出していなければ、出す結果。 */
function fakeResultDue(ctx: PolicyContext, claiming?: ClaimableRole): CpuIntent['result'] | undefined {
  const self = ctx.view.self;
  const role = ctx.view.knowledge.role;
  if (role !== 'werewolf' && role !== 'madman') return undefined;
  if (claiming !== 'seer' && !activeCos(ctx.board, 'seer').some((c) => c.by === self)) return undefined;
  if (resultsBy(ctx.board, self, 'divine').some((r) => r.day === ctx.board.day)) return undefined;
  const r = fakeDivine(ctx);
  return r && { kind: 'divine', target: r.target, color: r.result };
}

/** 自分がその色だと言った人。 */
export const reportedBy = (ctx: PolicyContext, color: Color): ReadonlySet<PlayerId> =>
  new Set(
    resultsBy(ctx.board, ctx.view.self)
      .filter((r) => r.result === color)
      .map((r) => r.target),
  );

/** 疑うだけの理由があるか（性格のしきい値と、要る根拠の数。信じている占い師・霊能者の黒は、それだけで足りる）。 */
export function hasGrounds(ctx: PolicyContext, p: PlayerId): boolean {
  const view = ctx.view.knowledge.role === 'werewolf' ? ctx.view.cover : ctx.view.truth;
  return (
    (view.result.wolf[p] ?? 0) >= ctx.personality.suspicionThreshold &&
    ((view.players[p]?.evidence.length ?? 0) >= ctx.personality.minEvidence ||
      believedResults(ctx.view, ctx.board).some((r) => r.target === p && r.result === 'black'))
  );
}

/** 疑う相手（性格のしきい値を超え、慎重は根拠が足りる人。人狼は仲間を外す）。 */
export function suspicionTarget(ctx: PolicyContext): PlayerId | undefined {
  const view = ctx.view.knowledge.role === 'werewolf' ? ctx.view.cover : ctx.view.truth;
  const mates = new Set(ctx.view.knowledge.wolfMates ?? []);
  // 自分で白を出した人は疑わない（結果と話が食い違う。C-06）
  const whites = reportedBy(ctx, 'white');
  const pool = alivePlayers(ctx.board).filter(
    (p) => p !== ctx.view.self && !mates.has(p) && !whites.has(p) && hasGrounds(ctx, p),
  );
  return argmax(pool, (p) => view.result.wolf[p] ?? 0, ctx.rng);
}

/** 今日たくさんの人に疑われていて、吊られそうか。 */
function underPressure({ board, view }: PolicyContext): boolean {
  const by = new Map<PlayerId, Set<PlayerId>>();
  for (const r of board.relations)
    if (r.day === board.day && r.type === 'suspect')
      by.set(r.to, (by.get(r.to) ?? new Set<PlayerId>()).add(r.from));
  const mine = by.get(view.self)?.size ?? 0;
  return (
    mine >= Math.max(3, alivePlayers(board).length * PRESSURE) &&
    [...by.values()].every((v) => v.size <= mine)
  );
}

/** 必ず話すこと（CO・結果報告・護衛先）。なければ undefined。 */
export function dueIntent(ctx: PolicyContext, input: DueInput = {}): CpuIntent | undefined {
  const claim = chooseCo(ctx, {
    fakeAs: input.fakeAs ?? null,
    ...(input.waits ? { waits: true } : {}),
    ...(input.round !== undefined ? { round: input.round } : {}),
    threatened: isThreatened(ctx.view.self, input.ballots ?? []) || underPressure(ctx),
  });
  if (claim) {
    // CO と一緒に結果も言う（「占い師です。初日は〇〇さんが白」）
    const withResult =
      claim === 'seer' || claim === 'medium'
        ? (unreportedResult(ctx, claim) ?? fakeResultDue(ctx, claim))
        : undefined;
    return intent(ctx, 'roleCo', {
      claimRole: claim,
      mustSpeak: true,
      ...(withResult ? { result: withResult, target: withResult.target } : {}),
    });
  }
  const result = unreportedResult(ctx) ?? fakeResultDue(ctx);
  if (result)
    return {
      ...intent(ctx, 'resultReport', { result, target: result.target, mustSpeak: true }),
      utterance: result.kind === 'medium' ? 'mediumReport' : 'divineReport',
    };
  const guarded = unreportedGuard(ctx);
  if (guarded !== undefined)
    return { ...intent(ctx, 'resultReport', { target: guarded, mustSpeak: true }), utterance: 'guardReport' };
  return undefined;
}

/** 自分が出した結果を、もう一度言う。 */
const restate = (ctx: PolicyContext, base: Partial<CpuIntent>, r: ResultRecord): CpuIntent => ({
  ...intent(ctx, 'resultReport', {
    ...base,
    target: r.target,
    result: { kind: r.kind, target: r.target, color: r.result },
  }),
  utterance: r.kind === 'medium' ? 'mediumReport' : 'divineReport',
});

/** 疑いの理由を言うセット（理由を聞かれたときの答えになる）。 */
export const REASON_SETS: readonly string[] = [
  'L-057',
  'L-058',
  'L-059',
  'L-060',
  'L-061',
  'L-062',
  'L-064',
  'L-065',
  'L-066',
  'L-067',
  'L-068',
  'L-069',
  'L-070',
  'L-071',
  'L-072',
  'L-073',
  'L-074',
  'L-076',
  'L-080',
  'L-081',
  'L-082',
  'L-083',
  'L-084',
  'L-086',
];
/** 疑いのセット → その理由に合う言い返し。 */
const ACCUSATION_REPLIES: Readonly<Record<string, string>> = {
  'L-057': 'L-111',
  'L-058': 'L-112',
  'L-060': 'L-116',
  'L-062': 'L-117',
  'L-063': 'L-124',
  'L-077': 'L-124',
};
/** 言われた理由があるときだけ意味の通る言い返し。 */
const SPECIFIC_OBJECTIONS: readonly string[] = ['L-111', 'L-112', 'L-115', 'L-116', 'L-117'];

/** 自分が最後に取った立場（疑い・庇い）。 */
function lastStance(board: Board, self: PlayerId, types: readonly ('suspect' | 'defend')[]) {
  return board.relations
    .filter((r) => r.from === self && (types as readonly string[]).includes(r.type))
    .at(-1);
}

/** 意見の変えやすい人が、疑うしきい値よりどこまで上の人狼度なら反論を受け入れるか。 */
const CONCEDE_MARGIN = 0.2;

/**
 * 反論を聞いて、疑いを引っこめるか。意見の変えやすい性格ほど受け入れる。
 * いちばん怪しい人と自分が黒を出した人には引かない（引いたあとに、その人に投票することになるため）。
 */
export function concedes(ctx: PolicyContext, p: PlayerId): boolean {
  const { wolf } = (ctx.view.knowledge.role === 'werewolf' ? ctx.view.cover : ctx.view.truth).result;
  const w = wolf[p] ?? 0;
  if (reportedBy(ctx, 'black').has(p)) return false;
  if (w < 0.2) return true;
  const { suspicionThreshold, opinionFlexibility } = ctx.personality;
  const worse = alivePlayers(ctx.board).some((q) => q !== ctx.view.self && q !== p && (wolf[q] ?? 0) > w);
  return worse && w < suspicionThreshold + CONCEDE_MARGIN * (opinionFlexibility - 0.2);
}

/** 向けられたことへの返事。質問・黒の結果・あなたからの疑いには必ず返す。 */
export function replyIntent(ctx: PolicyContext, to: Addressed, you?: PlayerId): CpuIntent {
  const { board } = ctx;
  const self = ctx.view.self;
  const base = { target: to.from, mustSpeak: true, reply: to } as const;
  switch (to.kind) {
    case 'defend':
      return intent(ctx, 'chat', { ...base, mustSpeak: false, prefer: ['L-250'], force: 'L-250' });
    case 'object': {
      const id = concedes(ctx, to.from) ? 'L-169' : 'L-170';
      return intent(ctx, 'answer', { ...base, mustSpeak: false, prefer: [id], force: id });
    }
    case 'black':
      return intent(ctx, 'object', { ...base, topic: 'accused' });
    case 'suspect': {
      const fit = to.setId !== undefined ? ACCUSATION_REPLIES[to.setId] : undefined;
      return intent(ctx, 'object', {
        ...base,
        mustSpeak: to.from === you,
        ...(fit ? { prefer: [fit], force: fit } : to.setId ? { avoid: SPECIFIC_OBJECTIONS } : {}),
      });
    }
    case 'question':
      break;
  }
  // 質問: 話題を決めずに聞かれたら、いま怪しいと思う人を答える
  const topic = to.topic ?? 'suspect';
  if (topic === 'accused') return intent(ctx, 'object', { ...base, topic });
  // 占い師を名乗る人が「どちらが本物か」を聞かれたら、自分が本物だと答える
  if (topic === 'truth' && activeCos(board, 'seer').some((c) => c.by === self))
    return intent(ctx, 'object', { ...base, topic, prefer: ['L-118'], force: 'L-118' });
  if (topic === 'reason') {
    const stance = lastStance(board, self, ['suspect', 'defend']);
    if (stance?.type === 'suspect' && isAlive(board, stance.to)) {
      // 自分がきょう黒を出した人なら、その結果が理由になる
      const black = resultsBy(board, self).findLast(
        (r) => r.day === board.day && r.target === stance.to && r.result === 'black',
      );
      if (black) return restate(ctx, base, black);
      return intent(ctx, 'suspect', {
        ...base,
        target: stance.to,
        prefer: REASON_SETS,
        force: 'L-063',
        spare: 'L-077',
      });
    }
    if (stance?.type === 'defend') return intent(ctx, 'answer', { ...base, topic: 'defendReason' });
    return intent(ctx, 'answer', { ...base, topic, prefer: ['L-156'], force: 'L-157' });
  }
  if (topic === 'result') {
    const last = resultsBy(board, self).findLast((r) => r.day === board.day);
    if (last) return restate(ctx, base, last);
  }
  return intent(ctx, 'answer', { ...base, topic });
}

/** 自分から出す話題で使う雑談（相づちや前置きは、それだけ言っても会話にならないので使わない）。 */
const CHAT_ALONE: readonly string[] = ['L-247', 'L-249', 'L-252', 'L-253', 'L-255', 'L-258', 'L-260'];
/** 始まってすぐのあいさつ。 */
const CHAT_EARLY: readonly string[] = ['L-249', 'L-259'];

/** 自分から出す話題。最後のラウンドは投票宣言だけ（もう宣言していれば undefined）。 */
export function openIntent(ctx: PolicyContext, input: OpenInput): CpuIntent | undefined {
  const { board } = ctx;
  const self = ctx.view.self;
  const day = board.day;
  const talk = input.conversation ?? { ...EMPTY_CONVERSATION, talks: Infinity };
  const today = talk.talks;
  if (input.lastRound) {
    if (board.declarations.some((d) => d.day === day && d.by === self)) return undefined;
    const voteFor = chooseVote(ctx, input.ballots ?? []);
    return voteFor === undefined ? undefined : intent(ctx, 'voteDeclare', { target: voteFor, voteFor });
  }
  const living = alivePlayers(board).filter((p) => p !== self);
  const stated = (type: 'suspect' | 'defend', p: PlayerId) =>
    board.relations.some((r) => r.day === day && r.from === self && r.to === p && r.type === type);
  const options: { make: () => CpuIntent; weight: number }[] = [];
  // 性格によって、出しやすい話題が違う
  const { topics } = temperOf(ctx);
  const add = (topic: Topic, weight: number, make: () => CpuIntent) =>
    options.push({ make, weight: weight * (topics[topic] ?? 1) });

  // 疑い: きょうまだ言っていない人だけ。手がかりが何もないうちは決めつけない
  const suspect = suspicionTarget(ctx);
  const grounded = today >= 4 || board.results.length > 0;
  if (suspect !== undefined && grounded && !stated('suspect', suspect))
    add('suspect', 3, () => intent(ctx, 'suspect', { target: suspect }));

  // 質問: 同じ人に集中させず、返事を待っている人と自分がもう聞いた人には重ねない。あなたへはラウンドごとに1つまで
  const askedCount = (p: PlayerId) => talk.asked.get(p) ?? 0;
  const mayAsk = (p: PlayerId) =>
    canAsk(talk, p) &&
    (p !== input.you || askedCount(p) < input.round) &&
    !board.relations.some((r) => r.day === day && r.from === self && r.to === p && r.type === 'question');
  const quiet = living.find((p) => mayAsk(p) && isQuietNow(talk, p, living.length + 1));
  if (quiet !== undefined) add('invite', 1.5, () => intent(ctx, 'question', { target: quiet }));
  if (input.you !== undefined && input.you !== self && living.includes(input.you) && mayAsk(input.you))
    add('question', 0.5, () => intent(ctx, 'question', { target: input.you! }));
  // 黒を出された人（きょうもう言い返していれば聞かない）。偽物と見た人の黒では問い詰めない
  const believed = believedResults(ctx.view, board);
  const blackedAlive = living.find(
    (p) =>
      believed.some((r) => r.target === p && r.result === 'black') &&
      !board.relations.some((r) => r.day === day && r.from === p && r.type === 'object'),
  );
  if (blackedAlive !== undefined && mayAsk(blackedAlive))
    add('question', 1, () => intent(ctx, 'question', { target: blackedAlive }));
  const lateCo = activeCos(board).find(
    (c) => c.day >= 2 && c.day === day && c.by !== self && living.includes(c.by),
  );
  if (lateCo && mayAsk(lateCo.by)) add('question', 0.8, () => intent(ctx, 'question', { target: lateCo.by }));
  const askable = living.filter((p) => p !== input.you && mayAsk(p));
  if (askable.length > 0) {
    const fewest = Math.min(...askable.map(askedCount));
    const pool = askable.filter((p) => askedCount(p) === fewest);
    add('question', 1, () => intent(ctx, 'question', { target: pick(ctx.rng, pool) }));
  }

  // 人狼は、仲間を知らない村人としての見立てで話す（本当の見立てで話すと、知っているはずのないことが分かってしまう）
  const seen = ctx.view.knowledge.role === 'werewolf' ? ctx.view.cover : ctx.view.truth;
  const wolfOf = (p: PlayerId) => seen.result.wolf[p] ?? 0;
  // 庇う: 他の人に疑われているが、自分の見立てでは白い人（人狼は仲間を庇うこともある）。自分で黒を出した人は庇わない
  const mates = new Set(ctx.view.knowledge.wolfMates ?? []);
  const myBlacks = reportedBy(ctx, 'black');
  const defendable = board.relations
    .filter((r) => r.day === day && r.type === 'suspect' && r.from !== self)
    .map((r) => r.to)
    .find(
      (p) =>
        p !== self &&
        isAlive(board, p) &&
        !stated('defend', p) &&
        !stated('suspect', p) &&
        !myBlacks.has(p) &&
        (mates.has(p) ? coversMate(ctx, p) : wolfOf(p) <= 0.2),
    );
  if (defendable !== undefined)
    add('defend', mates.has(defendable) ? 0.5 : 0.8, () => intent(ctx, 'defend', { target: defendable }));

  // 進行・まとめ・考察。進め方の提案は1日に1人、占い先の希望は2人まで
  const said = (c: CpuLineCategory) => talk.categories.get(c) ?? 0;
  if (said('proposeProgress') < 1)
    add('proposeProgress', day <= 1 ? 0.9 : 0.5, () => intent(ctx, 'proposeProgress'));
  // 占い師を名乗っていれば、占い先は頼む側でなく頼まれる側
  const seers = activeCos(board, 'seer').map((c) => c.by);
  if (said('requestTarget') < 2 && !seers.includes(self) && seers.some((p) => living.includes(p)))
    add('requestTarget', 0.5, () => intent(ctx, 'requestTarget'));
  if (day >= 2) add('summarize', 0.7, () => intent(ctx, 'summarize'));
  const rivalsOf = (role: 'seer' | 'medium') => activeCos(board, role).filter((c) => c.by !== self).length;
  if (rivalsOf('seer') >= 2 || rivalsOf('medium') >= 2)
    add('truthAnalysis', 1, () => intent(ctx, 'truthAnalysis'));
  if (day >= 2) {
    add('lineAnalysis', 0.5, () => intent(ctx, 'lineAnalysis'));
    add('breakdownAnalysis', 0.5, () => intent(ctx, 'breakdownAnalysis'));
  }

  // 意見の変更（前に疑った人が白く、庇った人が黒く見えてきた）
  const before = lastStance(board, self, ['suspect', 'defend']);
  if (
    before &&
    isAlive(board, before.to) &&
    ((before.type === 'suspect' && wolfOf(before.to) < 0.25) ||
      (before.type === 'defend' && wolfOf(before.to) >= 0.5))
  )
    add('changeOpinion', 1.2 * (0.5 + ctx.personality.opinionFlexibility), () =>
      intent(ctx, 'changeOpinion', { target: before.to }),
    );

  // 黙っているあなたに声をかける
  if (
    input.you !== undefined &&
    input.you !== self &&
    living.includes(input.you) &&
    isQuietNow(talk, input.you, living.length + 1)
  )
    add('invite', 0.4, () =>
      intent(ctx, 'userReaction', { target: input.you!, prefer: ['L-279', 'L-280', 'L-286'] }),
    );

  // パワープレイ: 人狼陣営は上級だけが自分から持ちかけ、村人陣営はどの難易度でも止めにかかる
  if (input.powerPlay) {
    const wolfSide = ctx.view.knowledge.role === 'werewolf' || ctx.view.knowledge.role === 'madman';
    if (!wolfSide || profileOf(ctx.difficulty).powerPlay) add('powerPlay', 3, () => intent(ctx, 'powerPlay'));
  }
  if (suspect === undefined || !grounded) add('hold', 0.8, () => intent(ctx, 'hold'));
  add('chat', today <= 3 ? 0.5 : 0.25, () =>
    intent(ctx, 'chat', { prefer: today <= 3 ? CHAT_EARLY : CHAT_ALONE }),
  );
  return options[
    weightedIndex(
      ctx.rng,
      options.map((o) => o.weight),
    )
  ]!.make();
}

/** CPU の質問に答えなかった回数から、その人への疑いの対数倍率（1回ごとに1.1倍。仕様 6.5）。 */
export function unansweredBias(unanswered: number, perQuestion = 1.1): number {
  return Math.max(0, unanswered) * Math.log(perQuestion);
}
