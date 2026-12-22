import { alivePlayers, buildBoard, type Board } from '../board/board';
import { append, retract, retractedIds, type FactLog } from '../board/log';
import type { QuestionTopic } from '../cpu/intent';
import {
  decideVote,
  progress,
  validateBallot,
  type Ballot,
  type Clock,
  type ProgressEvent,
} from '../rules/progress';
import { requiredNightActions, resolveNight, validateNightAction, type NightContext } from '../rules/night';
import { judgeWinner, type Winner } from '../rules/victory';
import { invariant } from '../shared/assert';
import {
  actorOf,
  type Fact,
  type FactId,
  type NightAction,
  type NightActionKind,
  type PlayerId,
  type Regulation,
  type Role,
} from '../types';
import { deal, firstNightReveal, withPrivateResults, type GmSecrets } from './deal';
import { derive, type Rng, type RngFactory } from './rng';

/**
 * ソロの進行エンジン（仕様 6.1、設計 4.2・5.2。GM-03）。
 * 朝の発表 → 昼の議論 → 投票 →（決選）→ 処刑 → 夜の行動 → 襲撃と護衛の解決 → 朝 … を、
 * あなたの発言・投票・夜の行動の入力で止まる状態機械にする。CPU の判断は関数（SoloBrain）で受ける。
 * 状態は値で、apply は新しい状態を返す（同じ入力・シードなら同じ流れ）。
 */

/** エンジンの版（進行の規則を変えたら上げる。再現テストの正解ファイルに記録する）。 */
export const ENGINE_VERSION = 2;

export const MIN_ROUNDS = 3;
export const MAX_ROUNDS = 8;

export interface SoloSetup {
  /** 席順のプレイヤー。 */
  readonly players: readonly PlayerId[];
  readonly you: PlayerId;
  readonly regulation: Regulation;
  readonly seed: number;
  readonly rng: RngFactory;
  /** あなたの役職の指定（練習）。 */
  readonly yourRole?: Role;
  /** 1日の議論のラウンド数（3〜8）。 */
  readonly rounds?: number;
  /** 最初の事実の時刻（エポックミリ秒。以降は1ずつ進める）。 */
  readonly at?: number;
}

export interface SoloState {
  readonly clock: Clock;
  readonly players: readonly PlayerId[];
  readonly you: PlayerId;
  readonly regulation: Regulation;
  readonly seed: number;
  readonly rng: RngFactory;
  readonly secrets: GmSecrets;
  /** 公開の事実ログ。 */
  readonly log: FactLog;
  /** その日の議論で終えたラウンド数。 */
  readonly round: number;
  readonly rounds: number;
  /** いまのラウンドで CPU が話した発言の数。 */
  readonly spoken: number;
  /** いまの投票（決選を含む）で集めた票。 */
  readonly ballots: readonly Ballot[];
  readonly runoffCandidates?: readonly PlayerId[];
  /** その日に処刑された人（霊能者が夜に知る）。 */
  readonly executed?: PlayerId;
  /** 騎士が前の夜に守った人。 */
  readonly previousGuard?: PlayerId;
  /** いまの夜に集めた行動。 */
  readonly pendingNight: readonly NightAction[];
  readonly winner?: Winner;
  /** 次の事実の時刻。 */
  readonly at: number;
}

/** エンジンが待っている入力。 */
export type Awaiting =
  | { readonly kind: 'talk' }
  | { readonly kind: 'vote'; readonly candidates: readonly PlayerId[] }
  | { readonly kind: 'night'; readonly action: NightActionKind; readonly candidates: readonly PlayerId[] }
  | { readonly kind: 'auto' }
  | { readonly kind: 'ended'; readonly winner: Winner };

export interface SaidFact {
  readonly fact: Fact;
  readonly status?: 'confirmed' | 'pending';
  readonly confidence?: number;
}

export type SoloCommand =
  /** あなたの発言（理解した事実）。 */
  | { readonly type: 'say'; readonly facts: readonly SaidFact[] }
  /** あなたの質問（質問の事実）。質問された CPU がラウンドを待たずに答える（UX-08）。 */
  | {
      readonly type: 'ask';
      readonly facts: readonly SaidFact[];
      readonly to: readonly PlayerId[];
      readonly topic?: QuestionTopic;
    }
  /** あなたの直前の発言の訂正（その事実を取り消す。UX-08）。 */
  | { readonly type: 'retract'; readonly ids: readonly FactId[] }
  /** CPU の発言を1つ進める。議論の終わりまで来ていれば投票へ（ADR 0025）。 */
  | { readonly type: 'nextLine' }
  /** CPU の発言をラウンドの終わりまで進める。最後のラウンドなら投票へ（自動対戦と再現テスト）。 */
  | { readonly type: 'nextRound' }
  /** 議論を打ち切って投票へ（「投票へ」）。 */
  | { readonly type: 'toVote' }
  /**
   * 投票の画面から議論へ戻る（「← プレイ画面へ」。押し間違えた「投票へ」を取り消す。UX-12）。
   * 決選と、あなたが投票した後は戻れない。ラウンドを使い切って投票に来たときは、議論をあと1ラウンドだけ残す。
   */
  | { readonly type: 'backToTalk' }
  | { readonly type: 'vote'; readonly target: PlayerId }
  | { readonly type: 'night'; readonly target: PlayerId }
  /** GM が自動で進める段階を1つ進める。 */
  | { readonly type: 'advance' };

/** 質問された CPU（1人か、みんな）と、質問の話題。 */
export interface AskInput {
  readonly to: readonly PlayerId[];
  readonly topic?: QuestionTopic;
}

export interface BrainContext {
  readonly state: SoloState;
  readonly board: Board;
  readonly rng: Rng;
}

/** CPU の判断（UX-15 の nextTurn、CPU-02 の方針などを包む）。 */
export interface SoloBrain {
  /** CPU の次の1発言（公開する事実）。だれも話すことがなければ空。 */
  talk(ctx: BrainContext): readonly Fact[];
  /** あなたの質問への受け答え（公開する事実）。なければ誰も答えない。 */
  reply?(ctx: BrainContext, ask: AskInput): readonly Fact[];
  vote(ctx: BrainContext, voter: PlayerId, candidates: readonly PlayerId[]): PlayerId;
  /** 夜の行動の対象（襲撃は人狼の1人が、仲間の希望をまとめて出す）。 */
  night(ctx: BrainContext, actor: PlayerId, kind: NightActionKind, candidates: readonly PlayerId[]): PlayerId;
}

// ---- 状態の読み取り ----

export function boardOf(state: SoloState): Board {
  return buildBoard(state.players, state.log);
}

export function roleOf(state: SoloState, p: PlayerId): Role {
  return state.secrets.roles[p]!;
}

function aliveSet(state: SoloState): Set<PlayerId> {
  return new Set(alivePlayers(boardOf(state)));
}

function nightContext(state: SoloState): NightContext {
  return {
    day: state.clock.day,
    regulation: state.regulation,
    roles: new Map(Object.entries(state.secrets.roles) as [PlayerId, Role][]),
    alive: aliveSet(state),
    ...(state.previousGuard !== undefined ? { previousGuard: state.previousGuard } : {}),
    ...(state.executed !== undefined ? { executed: state.executed } : {}),
  };
}

/** その夜に、その人ができる行動の対象。 */
export function nightCandidates(state: SoloState, actor: PlayerId, kind: NightActionKind): PlayerId[] {
  const ctx = nightContext(state);
  return state.players.filter(
    (target) => validateNightAction(ctx, { day: state.clock.day, kind, actor, target }) === null,
  );
}

/** 投票の候補（決選は候補だけ。自分は外す）。 */
export function voteCandidates(state: SoloState, voter: PlayerId): PlayerId[] {
  const alive = aliveSet(state);
  return state.players.filter(
    (t) => validateBallot({ by: voter, target: t }, alive, state.runoffCandidates) === null,
  );
}

/** あなたの番の夜の行動（なければ undefined）。襲撃は、生きている人狼のあなたが決める。 */
function yourNightAction(state: SoloState): NightActionKind | undefined {
  const ctx = nightContext(state);
  if (!ctx.alive.has(state.you)) return undefined;
  for (const r of requiredNightActions(ctx)) {
    if (!r.actors.includes(state.you)) continue;
    if (state.pendingNight.some((a) => a.kind === r.kind && (r.kind === 'attack' || a.actor === state.you)))
      continue;
    return r.kind;
  }
  return undefined;
}

export function awaiting(state: SoloState): Awaiting {
  const { phase } = state.clock;
  if (phase === 'ended') return { kind: 'ended', winner: state.winner! };
  if (phase === 'day') return { kind: 'talk' };
  if (phase === 'vote' || phase === 'runoff') {
    const alive = aliveSet(state);
    if (alive.has(state.you) && !state.ballots.some((b) => b.by === state.you))
      return { kind: 'vote', candidates: voteCandidates(state, state.you) };
    return { kind: 'auto' };
  }
  if (phase === 'night0' || phase === 'night') {
    const action = yourNightAction(state);
    if (action) return { kind: 'night', action, candidates: nightCandidates(state, state.you, action) };
  }
  return { kind: 'auto' };
}

// ---- 状態の更新 ----

function record(state: SoloState, facts: readonly SaidFact[]): SoloState {
  let log = state.log;
  let at = state.at;
  for (const f of facts) {
    log = append(log, f.fact, {
      at: at++,
      ...(f.status ? { status: f.status } : {}),
      ...(f.confidence !== undefined ? { confidence: f.confidence } : {}),
    }).log;
  }
  return { ...state, log, at };
}

const confirmed = (facts: readonly Fact[]): SaidFact[] => facts.map((fact) => ({ fact }));

function step(state: SoloState, event: ProgressEvent): SoloState {
  const s = progress(state.clock, event);
  const next = record({ ...state, clock: s.clock }, confirmed(s.facts));
  return s.winner ? { ...next, winner: s.winner } : next;
}

function winnerNow(state: SoloState): Winner | null {
  return judgeWinner([...aliveSet(state)].map((p) => roleOf(state, p)));
}

function rngFor(state: SoloState, purpose: 'talk' | 'vote' | 'night', ...keys: (string | number)[]): Rng {
  return state.rng(derive(state.seed, purpose, state.clock.day, ...keys));
}

function brainCtx(state: SoloState, rng: Rng): BrainContext {
  return { state, board: boardOf(state), rng };
}

/** 配役と初日の占いをして、初日の夜から始める。 */
export function startSolo(setup: SoloSetup): SoloState {
  const rounds = setup.rounds ?? 5;
  invariant(
    rounds >= MIN_ROUNDS && rounds <= MAX_ROUNDS,
    `議論のラウンドは${MIN_ROUNDS}〜${MAX_ROUNDS}（${rounds}）`,
  );
  invariant(setup.players.includes(setup.you), 'あなたが参加者にいない');
  const dealt = deal({
    players: setup.players,
    regulation: setup.regulation,
    seed: setup.seed,
    rng: setup.rng,
    you: setup.you,
    ...(setup.yourRole !== undefined ? { yourRole: setup.yourRole } : {}),
  });
  const secrets = firstNightReveal(dealt, setup.regulation, setup.seed, setup.rng);
  const state: SoloState = {
    clock: { day: 0, phase: 'setup' },
    players: setup.players,
    you: setup.you,
    regulation: setup.regulation,
    seed: setup.seed,
    rng: setup.rng,
    secrets,
    log: [],
    round: 0,
    rounds,
    spoken: 0,
    ballots: [],
    pendingNight: [],
    at: setup.at ?? 0,
  };
  return step(state, { type: 'begin' });
}

function finishNight(state: SoloState, brain: SoloBrain): SoloState {
  const ctx = nightContext(state);
  const actions = [...state.pendingNight];
  for (const r of requiredNightActions(ctx)) {
    const actors = r.kind === 'attack' ? r.actors.slice(0, 1) : r.actors;
    for (const actor of actors) {
      if (actions.some((a) => a.kind === r.kind && (r.kind === 'attack' || a.actor === actor))) continue;
      const candidates = nightCandidates(state, actor, r.kind);
      if (candidates.length === 0) continue;
      const target = brain.night(
        brainCtx(state, rngFor(state, 'night', r.kind, actor)),
        actor,
        r.kind,
        candidates,
      );
      invariant(candidates.includes(target), `CPU の夜の行動が無効（${r.kind}・${actor}→${target}）`);
      actions.push({ day: state.clock.day, kind: r.kind, actor, target });
    }
  }
  const resolution = resolveNight(ctx, actions);
  const guard = actions.find((a) => a.kind === 'guard');
  const { executed: _done, previousGuard: _prev, ...base } = state;
  let next: SoloState = {
    ...base,
    secrets: {
      ...withPrivateResults(state.secrets, resolution.privateResults),
      nightActions: [...state.secrets.nightActions, ...actions],
    },
    pendingNight: [],
    ...(guard ? { previousGuard: guard.target } : {}),
  };
  next = step(next, { type: 'endNight' });
  return record(next, confirmed(resolution.publicFacts));
}

function collectVotes(state: SoloState, brain: SoloBrain): SoloState {
  const alive = alivePlayers(boardOf(state));
  const runoff = state.clock.phase === 'runoff';
  const ballots = [...state.ballots];
  for (const voter of alive) {
    if (ballots.some((b) => b.by === voter)) continue;
    const candidates = voteCandidates(state, voter);
    if (candidates.length === 0) continue;
    const target = brain.vote(
      brainCtx(state, rngFor(state, 'vote', runoff ? 1 : 0, voter)),
      voter,
      candidates,
    );
    invariant(candidates.includes(target), `CPU の票が無効（${voter}→${target}）`);
    ballots.push({ by: voter, target });
  }
  const ordered = state.players.flatMap((p) => ballots.filter((b) => b.by === p));
  let next = record(
    state,
    confirmed(
      ordered.map((b) => ({ kind: 'vote', day: state.clock.day, by: b.by, target: b.target, runoff })),
    ),
  );
  const outcome = decideVote(ordered, {
    runoff,
    regulation: state.regulation,
    rng: state.rng(derive(state.seed, 'tie', state.clock.day)),
  });
  next = step({ ...next, ballots: [] }, { type: 'countVotes', outcome });
  if (outcome.kind === 'runoff') return { ...next, runoffCandidates: outcome.candidates };
  const { runoffCandidates: _r, ...rest } = next;
  return outcome.kind === 'execute' ? { ...rest, executed: outcome.target } : rest;
}

/** 1ラウンドの CPU の発言の数。最後のラウンドは、全員が投票先を言えるだけ取る。 */
export function linesPerRound(state: SoloState, round = state.round): number {
  const others = alivePlayers(boardOf(state)).filter((p) => p !== state.you).length;
  return round + 1 >= state.rounds ? Math.max(3, others) : Math.max(3, Math.round(others * 0.7));
}

/** CPU の1発言。決まった数だけ話すか、だれも話すことがなくなったらラウンドを終える。 */
function nextLine(state: SoloState, brain: SoloBrain): SoloState {
  const facts = brain.talk(brainCtx(state, rngFor(state, 'talk', state.round, state.spoken)));
  const spoken = state.spoken + 1;
  const next = record(state, confirmed(facts));
  return facts.length === 0 || spoken >= linesPerRound(state)
    ? { ...next, round: state.round + 1, spoken: 0 }
    : { ...next, spoken };
}

const toVote = (state: SoloState) => step({ ...state, ballots: [] }, { type: 'startVote' });

/** 入力を1つ受けて、次の状態を返す。受け付けない入力は例外にする。 */
export function apply(state: SoloState, command: SoloCommand, brain: SoloBrain): SoloState {
  const wait = awaiting(state);
  const phase = state.clock.phase;
  switch (command.type) {
    case 'say':
      invariant(wait.kind === 'talk', `いまは発言できない（${phase}）`);
      invariant(aliveSet(state).has(state.you), '亡くなった人は発言できない');
      return record(state, command.facts);
    case 'ask': {
      invariant(wait.kind === 'talk', `いまは発言できない（${phase}）`);
      const alive = aliveSet(state);
      invariant(alive.has(state.you), '亡くなった人は発言できない');
      invariant(
        command.to.length > 0 && command.to.every((p) => p !== state.you && alive.has(p)),
        '質問の相手が生きているほかの人でない',
      );
      const asked = record(state, command.facts);
      const ask: AskInput = { to: command.to, ...(command.topic ? { topic: command.topic } : {}) };
      const facts =
        brain.reply?.(brainCtx(asked, rngFor(asked, 'talk', 'reply', asked.log.length)), ask) ?? [];
      return record(asked, confirmed(facts));
    }
    case 'retract': {
      invariant(wait.kind === 'talk', `いまは訂正できない（${phase}）`);
      const gone = retractedIds(state.log);
      let { log, at } = state;
      for (const id of command.ids) {
        const entry = log.find((e) => e.id === id);
        invariant(entry !== undefined && !gone.has(id), `取り消せる事実がない（${id}）`);
        invariant(actorOf(entry.fact) === state.you, `あなたの発言でない（${id}）`);
        log = retract(log, id, at++).log;
      }
      return { ...state, log, at };
    }
    case 'nextLine':
      invariant(wait.kind === 'talk', `いまは議論の段階でない（${phase}）`);
      return state.round >= state.rounds ? toVote(state) : nextLine(state, brain);
    case 'nextRound': {
      invariant(wait.kind === 'talk', `いまは議論の段階でない（${phase}）`);
      let next = state;
      while (next.round === state.round && next.round < next.rounds) next = nextLine(next, brain);
      return next.round >= next.rounds ? toVote(next) : next;
    }
    case 'toVote':
      invariant(wait.kind === 'talk', `いまは議論の段階でない（${phase}）`);
      return toVote(state);
    case 'backToTalk':
      invariant(
        wait.kind === 'vote' && phase === 'vote' && state.ballots.length === 0,
        `いまは議論に戻れない（${phase}）`,
      );
      return {
        ...step(state, { type: 'backToTalk' }),
        round: Math.min(state.round, state.rounds - 1),
      };
    case 'vote':
      invariant(wait.kind === 'vote', `いまは投票できない（${phase}）`);
      invariant(wait.candidates.includes(command.target), `投票先が候補にない（${command.target}）`);
      return { ...state, ballots: [...state.ballots, { by: state.you, target: command.target }] };
    case 'night': {
      invariant(wait.kind === 'night', `いまは夜の行動ができない（${phase}）`);
      invariant(wait.candidates.includes(command.target), `対象が候補にない（${command.target}）`);
      const action: NightAction = {
        day: state.clock.day,
        kind: wait.action,
        actor: state.you,
        target: command.target,
      };
      return { ...state, pendingNight: [...state.pendingNight, action] };
    }
    case 'advance': {
      invariant(wait.kind === 'auto', `入力を待っている（${wait.kind}）`);
      switch (phase) {
        case 'night0':
        case 'night':
          return finishNight(state, brain);
        case 'morning':
          return step({ ...state, round: 0, spoken: 0 }, { type: 'endMorning', winner: winnerNow(state) });
        case 'vote':
        case 'runoff':
          return collectVotes(state, brain);
        case 'execution':
          return step(state, { type: 'endExecution', winner: winnerNow(state) });
        /* c8 ignore next 2 */
        default:
          throw new Error(`自動で進める段階でない（${phase}）`);
      }
    }
  }
}

/** 入力を待つところまで自動で進める。 */
export function runToInput(state: SoloState, brain: SoloBrain): SoloState {
  let s = state;
  while (awaiting(s).kind === 'auto') s = apply(s, { type: 'advance' }, brain);
  return s;
}
