import { activeCos, alivePlayers, declarationsOn, type Board } from '../board/board';
import type { CpuLineSet, Difficulty, PersonalityParams } from '../content';
import { retractedIds } from '../board/log';
import type { BrainContext, SoloBrain, SoloState } from '../gm/engine';
import { derive, pick } from '../gm/rng';
import { buildTable, type EnumerationTable } from '../inference/enumerate';
import { premisesOf, type Premises } from '../inference/premises';
import { isFinalDay } from '../rules/victory';
import {
  actorOf,
  CLAIMABLE_ROLES,
  dayOf,
  type ClaimableRole,
  type Fact,
  type Gender,
  type Personality,
  type PlayerId,
} from '../types';
import type { CpuIntent } from './intent';
import {
  attackWishes,
  chooseNightAction,
  chooseVote,
  combineAttack,
  dodgesGuard,
  guardedFirst,
  planFakeClaims,
  waitsToFake,
  type PolicyContext,
} from './policy';
import type { SituationEvents } from './situations';
import {
  emptyMemory,
  hear,
  nextTurn,
  runReply,
  type CpuSeat,
  type CpuUtterance,
  type TalkMemory,
} from './talk';
import { cpuView, type ViewOptions } from './view';

/**
 * CPU の判断をソロの進行エンジン（GM-03）につなぐ（CPU-13・GM-04・CPU-15）。
 * 発言は nextTurn（1つずつ）、投票と夜の行動は CPU-02 の方針。議論の記憶（聞いた発言・騙りの方針）は中に持つ。
 * 記憶はログの事実から作り直せる（途中から再開したとき）。
 * 同じ状態の列で呼べば同じ結果になる（乱数はゲームのシードから用途ごとに作る）。
 */

export interface CpuProfile {
  readonly personality: Personality;
  readonly params: PersonalityParams;
  readonly gender: Gender;
  /** キャラの副題（同じ性格の中での話し方の違い。なければ性格だけで決める）。 */
  readonly subtitle?: string;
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
  /** いまの記憶（発言の履歴・聞いたこと）を覚えておき、戻す関数を返す（先読みの破棄。WRK-03）。 */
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

/** 列挙の前提が同じかを見分ける文字列。 */
function premisesKey(p: Premises): string {
  return JSON.stringify([
    [...p.alive],
    p.claimants,
    [...p.divineResults],
    [...p.mediumResults],
    [...p.attacked],
    p.requireContinuing,
  ]);
}

export function createCpuBrain(opts: CpuBrainOptions): CpuBrain {
  const utterances: (CpuUtterance & { day: number; round: number })[] = [];
  const failures: CpuIntent[] = [];
  let plan: Record<PlayerId, ClaimableRole | null> | undefined;
  let memory: TalkMemory = emptyMemory(-1);
  /** 記憶に入れ終えたログの件数。 */
  let heard = 0;
  /** 内訳の列挙表。前提（CO・結果・死亡）が変わるまで使い回す。 */
  let table: { readonly key: string; readonly table: EnumerationTable } | undefined;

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
    const vouched = memory.vouches.get(self);
    const disowned = memory.disowns.get(self);
    const accused = memory.day === ctx.board.day ? memory.accuses.get(self) : undefined;
    return {
      board: ctx.board,
      regulation: ctx.state.regulation,
      view: cpuView(ctx.board, ctx.state.regulation, ctx.state.secrets.knowledge[self]!, {
        ...opts.view,
        settledRoles: settledRoles(ctx.state, ctx.board),
        ...(difficulty ? { difficulty } : {}),
        ...(vouched ? { vouched } : {}),
        ...(accused ? { accused } : {}),
        ...(disowned ? { disowned } : {}),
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
      memory,
      heard,
    };
    return () => {
      utterances.length = saved.utterances;
      failures.length = saved.failures;
      plan = saved.plan;
      memory = saved.memory;
      heard = saved.heard;
    };
  };

  /** 前に話した後にログへ足された発言（あなたの発言。再開したときは、その日の全員の発言）を聞く。 */
  const listen = (state: SoloState) => {
    const day = state.clock.day;
    if (memory.day !== day) memory = emptyMemory(day, memory);
    const fresh = state.log.slice(heard);
    heard = state.log.length;
    if (fresh.length === 0) return;
    const gone = retractedIds(state.log);
    let turn: Fact[] = [];
    let speaker: PlayerId | undefined;
    const flush = () => {
      if (speaker !== undefined && turn.length) memory = hear(memory, { speaker, facts: turn });
      turn = [];
    };
    for (const e of fresh) {
      const by = actorOf(e.fact);
      if (e.fact.kind === 'vote' || by === undefined || dayOf(e.fact) !== day) continue;
      if (e.status !== 'confirmed' || gone.has(e.id)) continue;
      if (by !== speaker || e.fact.kind === 'talk') flush();
      speaker = by;
      turn.push(e.fact);
    }
    flush();
    // あなたが訂正した発言への返事は、もう要らない
    if (fresh.some((e) => e.fact.kind === 'retract')) {
      const standing = state.log.filter((e) => !gone.has(e.id)).map((e) => e.fact);
      memory = {
        ...memory,
        threads: memory.threads.filter(
          (t) =>
            t.item.from !== state.you ||
            standing.some((f) =>
              f.kind === 'relation'
                ? f.day === day && f.from === state.you && f.to === t.to && f.type === t.item.kind
                : f.kind === 'divine' && t.item.kind === 'black' && f.by === state.you && f.target === t.to,
            ),
        ),
      };
    }
  };

  const tableOf = (state: SoloState, board: Board) => {
    const premises = premisesOf(board);
    const key = premisesKey(premises);
    if (table?.key !== key) table = { key, table: buildTable(premises, state.regulation) };
    return table.table;
  };

  /** 話した内容を記録し、全員が聞いたことにする。 */
  const spoken = (state: SoloState, list: readonly CpuUtterance[], round: number, opener = false): Fact[] => {
    const facts: Fact[] = [];
    for (const u of list) {
      utterances.push({ ...u, day: state.clock.day, round });
      memory = hear(memory, { speaker: u.speaker, facts: u.facts, utterance: u, opener });
      facts.push(...u.facts);
    }
    heard = state.log.length + facts.length;
    return facts;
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
        ...(opts.profiles[id]!.subtitle !== undefined ? { subtitle: opts.profiles[id]!.subtitle } : {}),
        knowledge: state.secrets.knowledge[id]!,
        fakeAs: plan[id] ?? null,
        waits: waitsToFake(
          state.rng(derive(state.seed, 'cpu', 'wait', state.players.indexOf(id))),
          difficultyOf(id),
        ),
        ...(opts.profiles[id]!.difficulty ? { difficulty: opts.profiles[id]!.difficulty } : {}),
      }));
  };

  /** 発言の組み立てに渡すもの（乱数は日・ラウンド・何番目か・席で決まる）。 */
  const talkInput = (state: SoloState, board: Board, keys: readonly (string | number)[]) => ({
    board,
    regulation: state.regulation,
    cpus: seatsOf(state, board),
    memory,
    events: eventsOf(state, board),
    you: state.you,
    sets: opts.sets,
    view: { ...opts.view, settledRoles: settledRoles(state, board) },
    ...(opts.difficulty ? { difficulty: opts.difficulty } : {}),
    rngOf: (p: PlayerId) => state.rng(derive(state.seed, 'cpu', ...keys, state.players.indexOf(p))),
    nameOf: opts.nameOf,
    table: tableOf(state, board),
  });

  return {
    checkpoint,
    utterances,
    failures,
    fakePlan,

    talk(ctx) {
      const { state, board } = ctx;
      listen(state);
      const round = state.round + 1;
      const result = nextTurn({
        ...talkInput(state, board, [state.clock.day, round, state.spoken]),
        round,
        ...(round >= state.rounds ? { lastRound: true } : {}),
        ballots: declarationsOn(board, state.clock.day).map((d) => ({ by: d.by, target: d.target })),
        rng: ctx.rng,
      });
      failures.push(...result.failures);
      return spoken(state, result.utterance ? [result.utterance] : [], round, result.opener);
    },

    reply(ctx, ask) {
      const { state, board } = ctx;
      listen(state);
      const list = runReply({
        ...talkInput(state, board, ['reply', state.clock.day, state.round, state.log.length]),
        you: state.you,
        to: ask.to,
        ...(ask.topic ? { topic: ask.topic } : {}),
      });
      return spoken(state, list, state.round);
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
        const views = wolves.map((w) => policy(ctx, w));
        // 避ける人は、人狼みんなで1人に決める（黒を出された人狼の見立てでは、その占い師は偽物になるので、ほかの仲間の見立ても使う）
        const avoid = dodgesGuard(ctx.rng, wolves[0] && difficultyOf(wolves[0]))
          ? views.map(guardedFirst).find((p) => p !== undefined)
          : undefined;
        const wishes = views.map((v) => {
          const all = attackWishes(v, avoid);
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
