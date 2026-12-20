import { activeCos, alivePlayers, isAlive, resultsBy, type Board } from '../board';
import type { CpuLineCategory, UtteranceCategory } from '../content';
import { chance, weightedIndex } from '../gm/rng';
import type { Ballot } from '../rules/progress';
import type { ClaimableRole, Color, PlayerId } from '../types';
import { utteranceCategoryOf } from '../utterance/categories';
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
  | 'result';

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
}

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

function intent(
  ctx: PolicyContext,
  category: CpuLineCategory,
  extra: Partial<Omit<CpuIntent, 'self' | 'category' | 'utterance' | 'priority'>> = {},
): CpuIntent {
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
  const pool = alivePlayers(ctx.board).filter(
    (p) =>
      p !== ctx.view.self &&
      !mates.has(p) &&
      (view.result.wolf[p] ?? 0) >= ctx.personality.suspicionThreshold &&
      (view.players[p]?.evidence.length ?? 0) >= ctx.personality.minEvidence,
  );
  return argmax(pool, (p) => view.result.wolf[p] ?? 0, ctx.rng);
}

/** 1体の CPU の、このラウンドの意図。 */
export function decideIntent(ctx: PolicyContext, input: IntentInput): CpuIntent {
  const self = ctx.view.self;
  // 1. CO と結果報告（必ず話す）
  const claim = chooseCo(ctx, {
    fakeAs: input.fakeAs ?? null,
    threatened: isThreatened(self, input.ballots ?? []),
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
  const asked = input.addressed?.at(-1);
  if (asked)
    return asked.kind === 'suspect'
      ? { ...intent(ctx, 'object', { target: asked.from, mustSpeak: true }), priority: 3 }
      : intent(ctx, 'answer', {
          target: asked.from,
          mustSpeak: true,
          ...(asked.topic ? { topic: asked.topic } : {}),
        });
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
  const quiet = alivePlayers(ctx.board).filter(
    (p) => p !== self && (ctx.view.truth.players[p]?.evidence ?? []).some((e) => e.feature === 'quiet'),
  );
  const suspectedByOthers = ctx.board.relations.filter(
    (r) => r.day === ctx.board.day && r.type === 'suspect' && r.from !== self,
  );
  const options: { make: () => CpuIntent; weight: number }[] = [];
  if (suspect) options.push({ make: () => intent(ctx, 'suspect', { target: suspect, speak }), weight: 3 });
  if (quiet.length)
    options.push({ make: () => intent(ctx, 'question', { target: quiet[0]!, speak }), weight: 1.5 });
  if (input.you !== undefined && input.you !== self && alivePlayers(ctx.board).includes(input.you))
    options.push({ make: () => intent(ctx, 'question', { target: input.you!, speak }), weight: 0.5 });
  // 黒が出た人・遅れて名乗った人・ほかの人に問いかける
  const living = alivePlayers(ctx.board).filter((p) => p !== self);
  const blackedAlive = living.find((p) =>
    ctx.board.results.some((r) => r.target === p && r.result === 'black'),
  );
  if (blackedAlive !== undefined)
    options.push({ make: () => intent(ctx, 'question', { target: blackedAlive, speak }), weight: 1 });
  const lateCo = activeCos(ctx.board).find((c) => c.day >= 2 && c.by !== self && living.includes(c.by));
  if (lateCo)
    options.push({ make: () => intent(ctx, 'question', { target: lateCo.by, speak }), weight: 0.8 });
  if (living.length > 0 && ctx.board.day >= 2)
    options.push({
      make: () => intent(ctx, 'question', { target: living[ctx.board.day % living.length]!, speak }),
      weight: 0.4,
    });
  // 庇う: 他の人に疑われているが、自分の見立てでは白い人（人狼は仲間を庇うこともある）
  const mates = new Set(ctx.view.knowledge.wolfMates ?? []);
  const defendable = suspectedByOthers
    .map((r) => r.to)
    .find(
      (p) =>
        p !== self && isAlive(ctx.board, p) && ((ctx.view.truth.result.wolf[p] ?? 0) <= 0.2 || mates.has(p)),
    );
  if (defendable !== undefined)
    options.push({
      make: () => intent(ctx, 'defend', { target: defendable, speak }),
      weight: mates.has(defendable) ? 0.8 : 1.2,
    });
  const agreeWith = suspectedByOthers.find((r) => r.to === suspect);
  if (agreeWith)
    options.push({
      make: () => intent(ctx, 'agree', { target: agreeWith.from, target2: agreeWith.to, speak }),
      weight: 2,
    });
  if (ctx.board.day >= 2) options.push({ make: () => intent(ctx, 'summarize', { speak }), weight: 0.7 });
  // 考察（真贋・ライン・内訳）
  const rivalsOf = (role: 'seer' | 'medium') =>
    activeCos(ctx.board, role).filter((c) => c.by !== self).length;
  if (rivalsOf('seer') >= 2 || rivalsOf('medium') >= 2)
    options.push({ make: () => intent(ctx, 'truthAnalysis', { speak }), weight: 1 });
  if (ctx.board.day >= 2) {
    options.push({ make: () => intent(ctx, 'lineAnalysis', { speak }), weight: 0.5 });
    options.push({ make: () => intent(ctx, 'breakdownAnalysis', { speak }), weight: 0.5 });
  }
  // 意見の変更（前に疑った人が白く、庇った人が黒く見えてきた）
  const wolfOf = (p: PlayerId) => ctx.view.truth.result.wolf[p] ?? 0;
  const lastStance = ctx.board.relations
    .filter((r) => r.from === self && (r.type === 'suspect' || r.type === 'defend'))
    .at(-1);
  if (
    lastStance &&
    isAlive(ctx.board, lastStance.to) &&
    ((lastStance.type === 'suspect' && wolfOf(lastStance.to) < 0.25) ||
      (lastStance.type === 'defend' && wolfOf(lastStance.to) >= 0.5))
  )
    options.push({ make: () => intent(ctx, 'changeOpinion', { target: lastStance.to, speak }), weight: 1.2 });
  // あなたへの反応（あなたが今日動いたら強めに）
  if (input.you !== undefined && input.you !== self && isAlive(ctx.board, input.you)) {
    const you = input.you;
    const day = ctx.board.day;
    const acted =
      ctx.board.relations.some((r) => r.from === you && r.day === day) ||
      ctx.board.cos.some((c) => c.by === you && c.day === day) ||
      ctx.board.results.some((r) => r.by === you && r.day === day);
    options.push({
      make: () => intent(ctx, 'userReaction', { target: you, speak }),
      weight: acted ? 1.2 : 0.4,
    });
  }
  // パワープレイ: 人狼陣営は上級だけが自分から持ちかけ、村人陣営はどの難易度でも止めにかかる
  if (input.powerPlay) {
    const wolfSide = ctx.view.knowledge.role === 'werewolf' || ctx.view.knowledge.role === 'madman';
    if (!wolfSide || profileOf(ctx.difficulty).powerPlay)
      options.push({ make: () => intent(ctx, 'powerPlay', { speak: true }), weight: 3 });
  }
  // 疑う相手がいなければ保留
  if (!suspect) options.push({ make: () => intent(ctx, 'hold', { speak }), weight: 0.8 });
  options.push({ make: () => intent(ctx, 'chat', { speak }), weight: 0.3 });
  return options[
    weightedIndex(
      ctx.rng,
      options.map((o) => o.weight),
    )
  ]!.make();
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
