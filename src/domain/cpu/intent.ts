import { activeCos, alivePlayers, isAlive, resultsBy, type Board } from '../board';
import type { CpuLineCategory, UtteranceCategory } from '../content';
import { chance, pick, weightedIndex } from '../gm/rng';
import type { Ballot } from '../rules/progress';
import type { ClaimableRole, Color, PlayerId } from '../types';
import { utteranceCategoryOf } from '../utterance/categories';
import { canAsk, isQuietNow, type Conversation } from './conversation';
import { profileOf } from './difficulty';
import { argmax, chooseCo, chooseVote, fakeDivine, isThreatened, type PolicyContext } from './policy';

/**
 * 発言の意図（設計 7.3 の CpuIntent、仕様 6.5。CPU-03）。話すか・何を言うか・誰に言うかを決める。
 * 優先度は「CO・結果報告」4 →「名指しされた人の回答」3 →「疑い・質問・投票宣言」2 →「同調・まとめ」1 → 雑談 0。
 */
export interface CpuIntent {
  readonly self: PlayerId;
  readonly speak: boolean;
  /** 必ず話す（CO・結果報告・名指しへの回答）。 */
  readonly mustSpeak: boolean;
  /** セリフのカテゴリ（CPU-04 で状況タグを選ぶ）。 */
  readonly category: CpuLineCategory;
  /** 盤面に記録するときの発言の分類（カテゴリの既定。状況タグが決まったら上書きする）。 */
  readonly utterance: UtteranceCategory;
  readonly priority: number;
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

/** 自分に向けられた名指しの質問・疑い（前の発言から後）。 */
export interface Addressed {
  readonly from: PlayerId;
  readonly kind: 'question' | 'suspect';
  readonly topic?: QuestionTopic;
}

export interface IntentInput {
  /** その日の何ラウンド目か（1から）。 */
  readonly round: number;
  /** 議論の最後のラウンドか（投票宣言をする）。 */
  readonly lastRound?: boolean;
  readonly addressed?: readonly Addressed[];
  /** 騙りの方針（planFakeClaims）。 */
  readonly fakeAs?: ClaimableRole | null;
  /** その日の宣言・票（流れを読む）。 */
  readonly ballots?: readonly Ballot[];
  /** あなた（CPU から質問することがある）。 */
  readonly you?: PlayerId;
  /** 人狼陣営が数で上回った（パワープレイの場面）。 */
  readonly powerPlay?: boolean;
  /** 今日の会話の流れ（なければ、流れを見ずに決める）。 */
  readonly conversation?: Conversation;
  /** 使わないカテゴリ（選び直すとき。同じ文しか出てこなかったカテゴリ）。 */
  readonly avoid?: ReadonlySet<CpuLineCategory>;
}

/** 1日のうちに、CPU からの疑いに必ず言い返す回数（それより多い分は、ほかの話をしてよい）。 */
const MAX_OBJECTIONS = 2;
/** 朝の反応を話す人数（1日）。 */
const MORNING_VOICES = 2;
/** 今日これだけの人に疑われたら、吊られそうとみなす（生きている人の割合。3人以上）。 */
const PRESSURE = 1 / 3;

const PRIORITY: Readonly<Partial<Record<CpuLineCategory, number>>> = {
  roleCo: 4,
  resultReport: 4,
  answer: 3,
  suspect: 2,
  question: 2,
  voteDeclare: 2,
  requestTarget: 2,
  agree: 1,
  summarize: 1,
  truthAnalysis: 1,
};

type IntentExtra = Partial<Omit<CpuIntent, 'self' | 'category' | 'utterance' | 'priority'>>;

function intent(ctx: PolicyContext, category: CpuLineCategory, extra: IntentExtra = {}): CpuIntent {
  return {
    self: ctx.view.self,
    speak: true,
    mustSpeak: false,
    category,
    utterance: utteranceCategoryOf(category, ''),
    priority: PRIORITY[category] ?? 0,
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

/** 報告していない護衛先（騎士で CO 済みのとき）。 */
function unreportedGuard(ctx: PolicyContext): PlayerId | undefined {
  const self = ctx.view.self;
  if (ctx.view.knowledge.role !== 'knight') return undefined;
  if (!activeCos(ctx.board, 'knight').some((c) => c.by === self)) return undefined;
  const claimed = new Set(ctx.board.guardClaims.filter((g) => g.by === self).map((g) => g.day));
  for (const r of ctx.view.knowledge.privateResults)
    if (r.kind === 'guard' && !claimed.has(r.day)) return r.target;
  return undefined;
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

/** 疑う相手（性格のしきい値を超え、慎重は根拠が足りる人。人狼は仲間を外す）。 */
export function suspicionTarget(ctx: PolicyContext): PlayerId | undefined {
  const view = ctx.view.knowledge.role === 'werewolf' ? ctx.view.cover : ctx.view.truth;
  const mates = new Set(ctx.view.knowledge.wolfMates ?? []);
  // 自分で白を出した人は疑わない（結果と話が食い違う。C-06）
  const mine = new Set(
    resultsBy(ctx.board, ctx.view.self)
      .filter((r) => r.result === 'white')
      .map((r) => r.target),
  );
  const pool = alivePlayers(ctx.board).filter(
    (p) =>
      p !== ctx.view.self &&
      !mates.has(p) &&
      !mine.has(p) &&
      (view.result.wolf[p] ?? 0) >= ctx.personality.suspicionThreshold &&
      (view.players[p]?.evidence.length ?? 0) >= ctx.personality.minEvidence,
  );
  return argmax(pool, (p) => view.result.wolf[p] ?? 0, ctx.rng);
}

/**
 * 名指しへの返事。黒を出されたことを聞かれたら反論し、疑いの理由を聞かれたら、疑っている人の根拠を言う
 * （答えの定型文の「理由を答える」は、信じた理由の文だけなので）。ほかは話題に合う答えを選ぶ。
 */
export function replyIntent(ctx: PolicyContext, asked: Addressed): CpuIntent {
  const extra = {
    target: asked.from,
    mustSpeak: true,
    ...(asked.topic ? { topic: asked.topic } : {}),
  };
  if (asked.kind === 'suspect' || asked.topic === 'accused')
    return { ...intent(ctx, 'object', extra), priority: 3 };
  if (asked.topic === 'reason') {
    const stance = ctx.board.relations
      .filter((r) => r.from === ctx.view.self && ['suspect', 'defend', 'agree'].includes(r.type))
      .at(-1);
    if (stance?.type === 'suspect' && stance.to !== asked.from && isAlive(ctx.board, stance.to))
      return { ...intent(ctx, 'suspect', { ...extra, target: stance.to }), priority: 3 };
  }
  return intent(ctx, 'answer', extra);
}

/** 今日たくさんの人に疑われていて、吊られそうか。 */
function underPressure(ctx: PolicyContext): boolean {
  const { board, view } = ctx;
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

/** 1体の CPU の、このラウンドの意図。 */
export function decideIntent(ctx: PolicyContext, input: IntentInput): CpuIntent {
  const self = ctx.view.self;
  const talk = input.conversation;
  const today = ctx.board.relations.filter((r) => r.day === ctx.board.day);
  // 1. CO と結果報告（必ず話す）
  const claim = chooseCo(ctx, {
    fakeAs: input.fakeAs ?? null,
    round: input.round,
    threatened: isThreatened(self, input.ballots ?? []) || (talk !== undefined && underPressure(ctx)),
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
  // 2. 名指しへの回答（必ず話す）
  const objections = today.filter((r) => r.from === self && r.type === 'object').length;
  const waiting = (input.addressed ?? []).filter(
    (a) => a.kind === 'question' || a.from === input.you || !talk || objections < MAX_OBJECTIONS,
  );
  // あなたの名指しを先に、次に新しいもの
  const asked = waiting.filter((a) => a.from === input.you).at(-1) ?? waiting.at(-1);
  if (asked) return replyIntent(ctx, asked);
  // 3. 最後のラウンドは投票宣言
  if (input.lastRound) {
    const voteFor = chooseVote(ctx, input.ballots ?? []);
    if (voteFor)
      return intent(ctx, 'voteDeclare', {
        target: voteFor,
        voteFor,
        speak: chance(ctx.rng, Math.max(0.5, ctx.personality.speakProbability)),
      });
  }
  // 4. 話すかどうか（性格の発言確率）
  const speak = chance(ctx.rng, ctx.personality.speakProbability);
  const suspect = suspicionTarget(ctx);
  const alive = alivePlayers(ctx.board);
  // 質問してよい相手（返事を待っている人・今日もう聞かれた人・自分が今日聞いた人は避ける）
  const askable = (p: PlayerId) =>
    !talk || (canAsk(talk, p) && !today.some((r) => r.from === self && r.to === p && r.type === 'question'));
  const quiet = alive.filter(
    (p) =>
      p !== self &&
      askable(p) &&
      (talk
        ? isQuietNow(talk, p, alive.length)
        : (ctx.view.truth.players[p]?.evidence ?? []).some((e) => e.feature === 'quiet')),
  );
  const suspectedByOthers = today.filter((r) => r.type === 'suspect' && r.from !== self);
  const options: { category: CpuLineCategory; weight: number; extra: () => IntentExtra }[] = [];
  const add = (category: CpuLineCategory, weight: number, extra: IntentExtra | (() => IntentExtra) = {}) =>
    options.push({ category, weight, extra: typeof extra === 'function' ? extra : () => extra });
  // 今日もう疑った人を、また同じように疑うのは控えめに
  const repeated = talk && today.some((r) => r.from === self && r.to === suspect && r.type === 'suspect');
  if (suspect) add('suspect', repeated ? 0.8 : 3, { target: suspect });
  if (quiet.length) add('question', 1.5, { target: quiet[0]! });
  if (input.you !== undefined && input.you !== self && alive.includes(input.you) && askable(input.you))
    add('question', 0.5, { target: input.you });
  // 黒が出た人・遅れて名乗った人・ほかの人に問いかける
  const living = alive.filter((p) => p !== self);
  const blackedAlive = living.find(
    (p) => askable(p) && ctx.board.results.some((r) => r.target === p && r.result === 'black'),
  );
  if (blackedAlive !== undefined) add('question', 1, { target: blackedAlive });
  const lateCo = activeCos(ctx.board).find(
    (c) => c.day >= 2 && c.by !== self && living.includes(c.by) && askable(c.by),
  );
  if (lateCo) add('question', 0.8, { target: lateCo.by });
  const others = living.filter(askable);
  if (others.length > 0 && ctx.board.day >= 2)
    add('question', 0.4, () => ({
      target: talk ? pick(ctx.rng, others) : others[ctx.board.day % others.length]!,
    }));
  // 庇う: 他の人に疑われているが、自分の見立てでは白い人（人狼は仲間を庇うこともある）
  const mates = new Set(ctx.view.knowledge.wolfMates ?? []);
  // 人狼は、仲間を知らない村人としての見立てで話す（仲間でない人をみな白と知っているので、本当の見立てで話すと見抜かれる）
  const seen = ctx.view.knowledge.role === 'werewolf' ? ctx.view.cover : ctx.view.truth;
  const wolfOf = (p: PlayerId) => seen.result.wolf[p] ?? 0;
  // 中級・上級の人狼は、黒を出された仲間は庇わない（庇うと、自分も人狼だと見抜かれる。ADR 0024）
  const coverable = (p: PlayerId) =>
    !profileOf(ctx.difficulty).wolvesProtectMates ||
    !ctx.board.results.some((r) => r.target === p && r.result === 'black');
  const myBlacks = new Set(
    resultsBy(ctx.board, self)
      .filter((r) => r.result === 'black')
      .map((r) => r.target),
  );
  const defendable = suspectedByOthers
    .map((r) => r.to)
    .find(
      (p) =>
        p !== self &&
        !myBlacks.has(p) &&
        isAlive(ctx.board, p) &&
        (mates.has(p) ? coverable(p) : wolfOf(p) <= 0.2),
    );
  if (defendable !== undefined) add('defend', mates.has(defendable) ? 0.8 : 1.2, { target: defendable });
  const agreeWith = suspectedByOthers.find((r) => r.to === suspect);
  if (agreeWith) add('agree', 2, { target: agreeWith.from, target2: agreeWith.to });
  if (ctx.board.day >= 2) add('summarize', 0.7);
  // 考察（真贋・ライン・内訳）
  const rivalsOf = (role: 'seer' | 'medium') =>
    activeCos(ctx.board, role).filter((c) => c.by !== self).length;
  if (rivalsOf('seer') >= 2 || rivalsOf('medium') >= 2) add('truthAnalysis', 1);
  if (ctx.board.day >= 2) {
    add('lineAnalysis', 0.5);
    add('breakdownAnalysis', 0.5);
  }
  // 意見の変更（前に疑った人が白く、庇った人が黒く見えてきた）
  const lastStance = ctx.board.relations
    .filter((r) => r.from === self && (r.type === 'suspect' || r.type === 'defend'))
    .at(-1);
  if (
    lastStance &&
    isAlive(ctx.board, lastStance.to) &&
    ((lastStance.type === 'suspect' && wolfOf(lastStance.to) < 0.25) ||
      (lastStance.type === 'defend' && wolfOf(lastStance.to) >= 0.5))
  )
    add('changeOpinion', 1.2, { target: lastStance.to });
  // あなたへの反応（あなたが今日動いたら強めに）
  if (input.you !== undefined && input.you !== self && isAlive(ctx.board, input.you)) {
    const you = input.you;
    const day = ctx.board.day;
    const acted =
      ctx.board.relations.some((r) => r.from === you && r.day === day) ||
      ctx.board.cos.some((c) => c.by === you && c.day === day) ||
      ctx.board.results.some((r) => r.by === you && r.day === day);
    // あなたが何も話していなければ、黙っているときだけ声をかける（話していないのに「いい意見」と言わない）
    if (!talk || talk.lastTalk.has(you) || isQuietNow(talk, you, alive.length))
      add('userReaction', acted ? 1.2 : 0.4, { target: you });
  }
  // パワープレイ: 人狼陣営は上級だけが自分から持ちかけ、村人陣営はどの難易度でも止めにかかる
  if (input.powerPlay) {
    const wolfSide = ctx.view.knowledge.role === 'werewolf' || ctx.view.knowledge.role === 'madman';
    if (!wolfSide || profileOf(ctx.difficulty).powerPlay) add('powerPlay', 3);
  }
  if (talk) {
    const said = (c: CpuLineCategory) => talk.categories.get(c) ?? 0;
    // 朝いちばんは、2人まで朝の出来事に触れる
    if (input.round === 1 && said('morningReaction') < MORNING_VOICES) add('morningReaction', 3);
    // 進め方の提案と占い先の希望は、1日に1〜2人だけ
    if (input.round >= 2 && said('proposeProgress') < 1) add('proposeProgress', 1);
    const seers = activeCos(ctx.board, 'seer').filter((c) => isAlive(ctx.board, c.by));
    if (input.round >= 3 && said('requestTarget') < 2 && seers.length && !seers.some((c) => c.by === self))
      add('requestTarget', 0.8);
  }
  // 疑う相手がいなければ保留
  if (!suspect) add('hold', 0.8);
  add('chat', 0.3);
  // 選び直しのときは、同じ文しか出てこなかったカテゴリを外す（すべて外れたら話さない）
  const avoid = input.avoid;
  const usable = avoid?.size ? options.filter((o) => !avoid.has(o.category)) : options;
  if (usable.length === 0) return intent(ctx, 'chat', { speak: false });
  const chosen =
    usable[
      weightedIndex(
        ctx.rng,
        usable.map((o) => o.weight),
      )
    ]!;
  // パワープレイの場面は必ず口に出す
  return intent(ctx, chosen.category, { ...chosen.extra(), speak: speak || chosen.category === 'powerPlay' });
}

/** 発言の順番（優先度の高い順、同じなら席順）。話さない意図は外す。 */
export function orderIntents(intents: readonly CpuIntent[], seats: readonly PlayerId[]): CpuIntent[] {
  return intents
    .filter((i) => i.speak || i.mustSpeak)
    .sort((a, b) => b.priority - a.priority || seats.indexOf(a.self) - seats.indexOf(b.self));
}

/** CPU の質問に答えなかった回数から、その人への疑いの対数倍率（1回ごとに1.1倍。仕様 6.5）。 */
export function unansweredBias(unanswered: number, perQuestion = 1.1): number {
  return Math.max(0, unanswered) * Math.log(perQuestion);
}

/** 盤面から、自分に向けられた名指しの質問・疑い（自分が最後に話した後）。 */
export function addressedSince(board: Board, self: PlayerId, sinceFactIndex: number): Addressed[] {
  return board.relations
    .filter((r, i) => i >= sinceFactIndex && r.to === self && (r.type === 'question' || r.type === 'suspect'))
    .map((r) => ({ from: r.from, kind: r.type as 'question' | 'suspect' }));
}
