import { effectiveEntries } from '../board/log';
import { activeCos, alivePlayers, declarationsOn, type Board } from '../board/board';
import type { CpuLineSet, Difficulty, PersonalityParams } from '../content';
import type { AskInput, BrainContext, SoloBrain, SoloState } from '../gm/engine';
import { derive, pick } from '../gm/rng';
import { isFinalDay } from '../rules/victory';
import {
  CLAIMABLE_ROLES,
  type ClaimableRole,
  type Fact,
  type Gender,
  type Personality,
  type PlayerId,
} from '../types';
import { conversationOf, type Conversation } from './conversation';
import type { Addressed, CpuIntent } from './intent';
import {
  attackWishes,
  chooseNightAction,
  chooseVote,
  combineAttack,
  planFakeClaims,
  type PolicyContext,
} from './policy';
import { runReply, runRound, type CpuSeat, type CpuUtterance } from './round';
import type { SituationEvents } from './situations';
import { cpuView, type ViewOptions } from './view';

/**
 * CPU の判断をソロの進行エンジン（GM-03）につなぐ（CPU-13・GM-04・CPU-15）。
 * 発言は runRound、投票と夜の行動は CPU-02 の方針。ラウンドをまたぐ記憶（名指し・最近使ったセット・騙りの方針）は中に持つ。
 * 同じ状態の列で呼べば同じ結果になる（乱数はゲームのシードから用途ごとに作る）。
 */

export interface CpuProfile {
  readonly personality: Personality;
  readonly params: PersonalityParams;
  readonly gender: Gender;
  /** この CPU だけの難易度（なければゲームの難易度。強さを比べる自動対戦で使う）。 */
  readonly difficulty?: Difficulty;
}

export interface CpuBrainOptions {
  /** CPU ごとの性格と性別（あなたは含めない）。 */
  readonly profiles: Readonly<Record<PlayerId, CpuProfile>>;
  readonly sets: readonly CpuLineSet[];
  readonly view: ViewOptions;
  readonly difficulty?: Difficulty;
  readonly nameOf: (p: PlayerId) => string;
}

export interface CpuBrain extends Required<SoloBrain> {
  /** これまでの CPU の発言（日・ラウンドつき）。 */
  readonly utterances: readonly (CpuUtterance & { readonly day: number; readonly round: number })[];
  /** 必ず話すはずが文にできなかった意図。 */
  readonly failures: readonly CpuIntent[];
  /** 騙りの方針（振り返りで公開する）。 */
  fakePlan(state: SoloState): Readonly<Record<PlayerId, ClaimableRole | null>>;
  /** いまの記憶（発言の履歴・話しかけ・最近のセット）を覚えておき、戻す関数を返す（先読みの破棄。WRK-03）。 */
  checkpoint(): () => void;
  /** 人狼の CPU それぞれの、いちばん襲撃したい人（あなたが人狼のとき仲間の希望として見せる。UI-06）。 */
  mateWishes(ctx: BrainContext, candidates: readonly PlayerId[]): Readonly<Record<PlayerId, PlayerId>>;
}

/** 盤面から、その日の出来事（朝の反応・処刑反応に使う）。 */
export function eventsOf(state: SoloState, board: Board): SituationEvents {
  const day = state.clock.day;
  const attacked = board.deaths.find((d) => d.cause === 'attack' && d.day === day)?.target;
  const executed = board.deaths.find((d) => d.cause === 'execute' && d.day === day - 1)?.target;
  const alive = alivePlayers(board).length;
  const knownBlackExecuted = board.deaths.filter(
    (d) =>
      d.cause === 'execute' &&
      board.results.some((r) => r.kind === 'medium' && r.target === d.target && r.result === 'black'),
  ).length;
  const wolves = Math.max(1, state.regulation.roles.werewolf - knownBlackExecuted);
  // 人狼陣営（人狼と狂人）が数で上回った（GM が知る本当の数。CPU の人狼・狂人はパワープレイを考える）
  const living = alivePlayers(board);
  const wolfSide = living.filter((p) => ['werewolf', 'madman'].includes(state.secrets.roles[p]!)).length;
  const powerPlay =
    living.some((p) => state.secrets.roles[p] === 'werewolf') && wolfSide * 2 >= living.length;
  return {
    ...(powerPlay ? { powerPlay: true } : {}),
    ...(attacked !== undefined ? { attacked } : {}),
    ...(day >= 2 && attacked === undefined ? { peaceful: true } : {}),
    ...(executed !== undefined ? { executed } : {}),
    ...(isFinalDay(alive, wolves) ? { finalDay: true } : {}),
  };
}

/**
 * 名乗ったのが1人だけで、そのあとほかの人が（生きている人の半分以上）話しても対抗が出なかった役職。
 * 本物は対抗が出たらすぐ名乗る（chooseCo）ので、ここまで来れば名乗った人が本物らしい（ADR 0024）。
 */
export function settledRoles(state: SoloState, board: Board): ClaimableRole[] {
  const half = alivePlayers(board).length / 2;
  return CLAIMABLE_ROLES.filter((role) => {
    const cos = activeCos(board, role);
    if (cos.length !== 1) return false;
    const co = cos[0]!;
    const at = state.log.findIndex((e) => e.id === co.factId);
    const heard = state.log.slice(at + 1).filter((e) => e.fact.kind === 'talk' && e.fact.by !== co.by).length;
    return heard >= half;
  });
}

export function createCpuBrain(opts: CpuBrainOptions): CpuBrain {
  const utterances: (CpuUtterance & { day: number; round: number })[] = [];
  const failures: CpuIntent[] = [];
  let plan: Record<PlayerId, ClaimableRole | null> | undefined;
  let addressed = new Map<PlayerId, readonly Addressed[]>();
  let recentSets = new Map<PlayerId, ReadonlyMap<string, number>>();
  let seenRelations = 0;
  let day = -1;

  const difficultyOf = (p: PlayerId): Difficulty | undefined =>
    opts.profiles[p]?.difficulty ?? opts.difficulty;

  const fakePlan = (state: SoloState) => {
    plan ??= planFakeClaims(
      state.secrets.roles,
      Object.fromEntries(Object.entries(opts.profiles).map(([p, prof]) => [p, prof.params])),
      state.rng(derive(state.seed, 'cpu', 'plan')),
      difficultyOf,
    );
    return plan;
  };

  const policy = (ctx: BrainContext, self: PlayerId): PolicyContext => {
    const difficulty = difficultyOf(self);
    return {
      board: ctx.board,
      regulation: ctx.state.regulation,
      view: cpuView(ctx.board, ctx.state.regulation, ctx.state.secrets.knowledge[self]!, {
        ...opts.view,
        settledRoles: settledRoles(ctx.state, ctx.board),
        ...(difficulty ? { difficulty } : {}),
      }),
      personality: opts.profiles[self]!.params,
      rng: ctx.rng,
      ...(difficulty ? { difficulty } : {}),
    };
  };

  const checkpoint = () => {
    const saved = {
      utterances: utterances.length,
      failures: failures.length,
      plan,
      addressed,
      recentSets,
      seenRelations,
      day,
    };
    return () => {
      utterances.length = saved.utterances;
      failures.length = saved.failures;
      plan = saved.plan;
      addressed = saved.addressed;
      recentSets = saved.recentSets;
      seenRelations = saved.seenRelations;
      day = saved.day;
    };
  };

  /** あなたからの名指し（前に見た後に足された関係）を、次のラウンドで答えることに加える。日が変わったら忘れる。 */
  const takeYours = (state: SoloState, board: Board, ask?: AskInput) => {
    if (state.clock.day !== day) {
      day = state.clock.day;
      addressed = new Map();
    }
    for (const r of board.relations.slice(seenRelations))
      if (
        r.from === state.you &&
        (r.type === 'question' || r.type === 'suspect') &&
        opts.profiles[r.to] &&
        !(r.type === 'question' && ask?.to.includes(r.to))
      )
        addressed.set(r.to, [...(addressed.get(r.to) ?? []), { from: r.from, kind: r.type }]);
  };

  /** 今日のここまでの会話の流れ（公開の事実と、CPU のセリフから）。 */
  const conversation = (state: SoloState): Conversation => {
    const facts = effectiveEntries(state.log).map((e) => e.fact);
    let from = 0;
    facts.forEach((f, i) => {
      if (f.kind === 'phase' && f.phase === 'morning') from = i;
    });
    return conversationOf(
      facts.slice(from),
      utterances
        .filter((u) => u.day === state.clock.day)
        .map((u) => ({
          speaker: u.speaker,
          setId: u.line.setId,
          category: u.intent.category,
          text: u.line.text,
        })),
    );
  };

  /** 生きている CPU の席（プロフィールのある人だけ。自動対戦では、あなたの席も CPU が受け持つ）。 */
  const seatsOf = (state: SoloState, board: Board): CpuSeat[] => {
    const plan = fakePlan(state);
    return alivePlayers(board)
      .filter((p) => opts.profiles[p] !== undefined)
      .map((id) => ({
        id,
        personality: opts.profiles[id]!.personality,
        params: opts.profiles[id]!.params,
        gender: opts.profiles[id]!.gender,
        knowledge: state.secrets.knowledge[id]!,
        fakeAs: plan[id] ?? null,
        ...(opts.profiles[id]!.difficulty ? { difficulty: opts.profiles[id]!.difficulty } : {}),
      }));
  };

  return {
    checkpoint,
    utterances,
    failures,
    fakePlan,

    talk(ctx) {
      const { state, board } = ctx;
      takeYours(state, board);
      const round = state.round + 1;
      const result = runRound({
        board,
        regulation: state.regulation,
        cpus: seatsOf(state, board),
        seats: state.players,
        round,
        ...(round >= state.rounds ? { lastRound: true } : {}),
        addressed,
        recentSets,
        events: eventsOf(state, board),
        conversation: conversation(state),
        ballots: declarationsOn(board, state.clock.day).map((d) => ({ by: d.by, target: d.target })),
        you: state.you,
        sets: opts.sets,
        view: { ...opts.view, settledRoles: settledRoles(state, board) },
        ...(opts.difficulty ? { difficulty: opts.difficulty } : {}),
        rngOf: (p) => state.rng(derive(state.seed, 'cpu', state.clock.day, round, state.players.indexOf(p))),
        nameOf: opts.nameOf,
      });
      addressed = new Map(result.addressed);
      recentSets = new Map(result.recentSets);
      failures.push(...result.failures);
      const facts: Fact[] = [];
      for (const u of result.utterances) {
        utterances.push({ ...u, day: state.clock.day, round });
        facts.push(...u.facts);
      }
      seenRelations = board.relations.length + facts.filter((f) => f.kind === 'relation').length;
      return facts;
    },

    reply(ctx, ask) {
      const { state, board } = ctx;
      // 質問された CPU はいま答えるので、その質問は次のラウンドに持ち越さない
      takeYours(state, board, ask);
      const key = ['reply', state.clock.day, state.round, board.relations.length] as const;
      const result = runReply({
        board,
        regulation: state.regulation,
        cpus: seatsOf(state, board),
        seats: state.players,
        you: state.you,
        to: ask.to,
        ...(ask.topic ? { topic: ask.topic } : {}),
        recentSets,
        events: eventsOf(state, board),
        conversation: conversation(state),
        sets: opts.sets,
        view: { ...opts.view, settledRoles: settledRoles(state, board) },
        ...(opts.difficulty ? { difficulty: opts.difficulty } : {}),
        rngOf: (p) => state.rng(derive(state.seed, 'cpu', ...key, state.players.indexOf(p))),
        rng: state.rng(derive(state.seed, 'cpu', ...key)),
        nameOf: opts.nameOf,
      });
      for (const [p, list] of result.addressed) addressed.set(p, [...(addressed.get(p) ?? []), ...list]);
      recentSets = new Map(result.recentSets);
      const facts: Fact[] = [];
      for (const u of result.utterances) {
        utterances.push({ ...u, day: state.clock.day, round: state.round });
        facts.push(...u.facts);
      }
      seenRelations = board.relations.length + facts.filter((f) => f.kind === 'relation').length;
      return facts;
    },

    vote(ctx, voter, candidates) {
      const ballots = declarationsOn(ctx.board, ctx.state.clock.day).map((d) => ({
        by: d.by,
        target: d.target,
      }));
      return chooseVote(policy(ctx, voter), ballots, candidates) ?? pick(ctx.rng, candidates);
    },

    mateWishes(ctx, candidates) {
      const { state, board } = ctx;
      const out: Record<PlayerId, PlayerId> = {};
      for (const w of alivePlayers(board)) {
        if (state.secrets.roles[w] !== 'werewolf' || !opts.profiles[w]) continue;
        const all = attackWishes(policy(ctx, w));
        let best: PlayerId | undefined;
        for (const c of candidates) if (best === undefined || (all[c] ?? 0) > (all[best] ?? 0)) best = c;
        if (best !== undefined) out[w] = best;
      }
      return out;
    },

    night(ctx, actor, kind, candidates) {
      const { state, board } = ctx;
      if (kind === 'attack') {
        const wolves = alivePlayers(board).filter(
          (p) => state.secrets.roles[p] === 'werewolf' && opts.profiles[p],
        );
        const wishes = wolves.map((w) => {
          const all = attackWishes(policy(ctx, w));
          return Object.fromEntries(Object.entries(all).filter(([p]) => candidates.includes(p as PlayerId)));
        });
        return combineAttack(wishes, ctx.rng) ?? pick(ctx.rng, candidates);
      }
      const action = chooseNightAction(policy(ctx, actor), state.clock.day, state.previousGuard);
      return action && action.kind === kind && candidates.includes(action.target)
        ? action.target
        : pick(ctx.rng, candidates);
    },
  };
}
