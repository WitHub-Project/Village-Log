import { activeCos, alivePlayers, resultsBy, type Board } from '../board';
import type { Difficulty, PersonalityParams } from '../content';
import { pick, shuffle, type Rng } from '../gm/rng';
import { tally, type Ballot } from '../rules/progress';
import {
  type ClaimableRole,
  type Color,
  type NightAction,
  type PlayerId,
  type Regulation,
  type Role,
} from '../types';
import { remainingExecutions } from '../rules/victory';
import { profileOf } from './difficulty';
import type { CpuView } from './view';

/**
 * 役職ごとの行動方針（仕様 6.4、設計 7.3。CPU-02）。どれも純粋な関数で、乱数は引数で受ける。
 * CPU は本当の役職を GM から聞かず、自分の知識（CpuView）だけで決める。
 */
export interface PolicyContext {
  readonly board: Board;
  readonly regulation: Regulation;
  readonly view: CpuView;
  readonly personality: PersonalityParams;
  readonly rng: Rng;
  readonly difficulty?: Difficulty;
}

const EPS = 1e-9;
const roleOf = (ctx: PolicyContext): Role => ctx.view.knowledge.role ?? 'villager';
const others = (ctx: PolicyContext): PlayerId[] => alivePlayers(ctx.board).filter((p) => p !== ctx.view.self);
const mates = (ctx: PolicyContext): ReadonlySet<PlayerId> => new Set(ctx.view.knowledge.wolfMates ?? []);

/** 点数が最大の人（同点は乱数で）。候補がなければ undefined。 */
export function argmax(
  candidates: readonly PlayerId[],
  score: (p: PlayerId) => number,
  rng: Rng,
): PlayerId | undefined {
  if (candidates.length === 0) return undefined;
  const scores = candidates.map(score);
  const best = Math.max(...scores);
  return pick(
    rng,
    candidates.filter((_, i) => scores[i]! >= best - EPS),
  );
}

/** 自分が占って黒だった、生きている人。 */
function myBlacks(ctx: PolicyContext): PlayerId[] {
  const alive = new Set(alivePlayers(ctx.board));
  return ctx.view.knowledge.privateResults
    .filter((r) => r.kind === 'divine' && r.result === 'black' && alive.has(r.target))
    .map((r) => (r as { target: PlayerId }).target);
}

// ---- 投票 ----

/**
 * 投票先（仕様 6.4）。村人陣営は人狼度が最も高い人（占い師は自分の黒先を優先）。
 * 人狼は仲間以外で村人から見て人狼度が高い人。ただし仲間が吊られる流れなら多数派に合わせる。狂人は村人らしい人。
 * ballots はその日にすでに出た宣言や票（流れを読むのに使う）。
 */
export function chooseVote(
  ctx: PolicyContext,
  ballots: readonly Ballot[] = [],
  candidates?: readonly PlayerId[],
): PlayerId | undefined {
  const pool = others(ctx).filter((p) => !candidates || candidates.includes(p));
  const role = roleOf(ctx);
  const truth = ctx.view.truth.result.wolf;
  const cover = ctx.view.cover.result.wolf;
  const profile = profileOf(ctx.difficulty);
  if (role === 'werewolf') {
    const m = mates(ctx);
    const { top, max } = tally(ballots);
    if (top.length === 1 && max >= 2 && m.has(top[0]!) && pool.includes(top[0]!)) return top[0];
    const notMates = pool.filter((p) => !m.has(p));
    // 上級は仲間と票を分ける（仲間が入れた人は避ける）
    const mateTargets = new Set(ballots.filter((b) => m.has(b.by)).map((b) => b.target));
    const split = profile.splitWolfVotes ? notMates.filter((p) => !mateTargets.has(p)) : [];
    const choices = split.length ? split : notMates.length ? notMates : pool;
    return argmax(choices, (p) => cover[p] ?? 0, ctx.rng);
  }
  if (role === 'madman') return argmax(pool, (p) => -(truth[p] ?? 0), ctx.rng);
  const blacks = myBlacks(ctx).filter((p) => pool.includes(p));
  if (role === 'seer' && blacks.length) return argmax(blacks, (p) => truth[p] ?? 0, ctx.rng);
  // 上級は吊り数を数え、余裕があれば偽らしい占い師 CO から吊る
  if (profile.countExecutions) {
    const alive = alivePlayers(ctx.board).length;
    const wolvesLeft = Math.round(alivePlayers(ctx.board).reduce((n, p) => n + (truth[p] ?? 0), 0));
    const fakes = activeCos(ctx.board, 'seer')
      .map((c) => c.by)
      .filter((p) => pool.includes(p) && (ctx.view.truth.claimTruth.seer[p] ?? 1) < 0.3);
    if (fakes.length && remainingExecutions(alive) > wolvesLeft)
      return argmax(fakes, (p) => truth[p] ?? 0, ctx.rng);
  }
  return argmax(pool, (p) => truth[p] ?? 0, ctx.rng);
}

// ---- 夜の行動 ----

/** 占い先: グレー（CO していない・自分が占っていない・確定していない）の中で、人狼度が高いか見立てが割れている人。 */
export function chooseDivine(ctx: PolicyContext): PlayerId | undefined {
  const divined = new Set(
    ctx.view.knowledge.privateResults
      .filter((r) => r.kind === 'divine')
      .map((r) => (r as { target: PlayerId }).target),
  );
  const claimed = new Set(activeCos(ctx.board).map((c) => c.by));
  const players = ctx.view.truth.players;
  const gray = others(ctx).filter((p) => !divined.has(p) && players[p]?.status === 'estimate');
  const pool = gray.filter((p) => !claimed.has(p));
  const p = (q: PlayerId) => ctx.view.truth.result.wolf[q] ?? 0;
  return argmax(pool.length ? pool : gray, (q) => 0.7 * p(q) + 0.3 * (1 - Math.abs(2 * p(q) - 1)), ctx.rng);
}

/** 護衛先: 本物らしい占い師、なければ確白の人。連続ガードの制限を守る（previousGuard）。 */
export function chooseGuard(ctx: PolicyContext, previousGuard?: PlayerId): PlayerId | undefined {
  const blocked = (p: PlayerId) => !ctx.regulation.consecutiveGuard && p === previousGuard;
  const pool = others(ctx).filter((p) => !blocked(p));
  const truth = ctx.view.truth.claimTruth.seer;
  const seers = pool.filter((p) => (truth[p] ?? 0) >= 0.5);
  if (seers.length) return argmax(seers, (p) => truth[p] ?? 0, ctx.rng);
  const whites = pool.filter((p) => ctx.view.truth.players[p]?.status === 'confirmedWhite');
  if (whites.length) return argmax(whites, () => 0, ctx.rng);
  const mediums = ctx.view.truth.claimTruth.medium;
  return argmax(
    pool,
    (p) => Math.max(truth[p] ?? 0, mediums[p] ?? 0) - (ctx.view.truth.result.wolf[p] ?? 0),
    ctx.rng,
  );
}

/**
 * 襲撃の希望点（人狼1体分）: 本物らしい占い師・霊能者、確白、自分たちを疑う人を優先する。仲間と自分は0。
 * GM は人狼全員の希望点を合計して襲撃先を決める（combineAttack）。
 */
export function attackWishes(ctx: PolicyContext): Record<PlayerId, number> {
  const m = mates(ctx);
  const wolves = new Set([ctx.view.self, ...m]);
  const cover = ctx.view.cover;
  const out: Record<PlayerId, number> = {};
  for (const p of others(ctx)) {
    if (m.has(p)) continue;
    const suspicion = ctx.board.relations.filter(
      (r) => r.from === p && wolves.has(r.to) && r.type === 'suspect',
    ).length;
    out[p] =
      2 * (cover.claimTruth.seer[p] ?? 0) +
      1 * (cover.claimTruth.medium[p] ?? 0) +
      (cover.players[p]?.status === 'confirmedWhite' ? 1.5 : 0) +
      0.5 * Math.min(3, suspicion) +
      0.3 * (1 - (cover.result.wolf[p] ?? 0));
  }
  return out;
}

/** 人狼全員の希望点を合計して、最も高い人を襲撃する。 */
export function combineAttack(
  wishes: readonly Readonly<Record<PlayerId, number>>[],
  rng: Rng,
): PlayerId | undefined {
  const total = new Map<PlayerId, number>();
  for (const w of wishes)
    for (const [p, s] of Object.entries(w) as [PlayerId, number][]) total.set(p, (total.get(p) ?? 0) + s);
  return argmax([...total.keys()], (p) => total.get(p)!, rng);
}

/** その夜の行動（人狼の襲撃は combineAttack でまとめるので、ここでは占いと護衛だけ）。 */
export function chooseNightAction(
  ctx: PolicyContext,
  day: number,
  previousGuard?: PlayerId,
): NightAction | undefined {
  const role = roleOf(ctx);
  const actor = ctx.view.self;
  if (role === 'seer') {
    const target = chooseDivine(ctx);
    return target && { day, kind: 'divine', actor, target };
  }
  if (role === 'knight' && day > 0) {
    const target = chooseGuard(ctx, previousGuard);
    return target && { day, kind: 'guard', actor, target };
  }
  return undefined;
}

// ---- CO ----

/** 騙りの方針（ゲームの初めに決め、振り返りで公開する）。人狼は性格の騙り率で、占い師を騙るのは人狼1体まで。 */
export function planFakeClaims(
  roles: Readonly<Record<PlayerId, Role>>,
  personalities: Readonly<Record<PlayerId, PersonalityParams>>,
  rng: Rng,
  difficulty: Difficulty = 'normal',
): Record<PlayerId, ClaimableRole | null> {
  const scale = profileOf(difficulty).fakeRateScale;
  const out: Record<PlayerId, ClaimableRole | null> = {};
  let wolfFaker = false;
  const players = Object.keys(roles) as PlayerId[];
  for (const p of shuffle(
    rng,
    players.filter((q) => personalities[q] !== undefined),
  )) {
    const role = roles[p]!;
    const pers = personalities[p]!;
    if (role === 'werewolf') {
      const fake: boolean = !wolfFaker && rng.float() < pers.fakeSeerRateAsWolf * scale;
      wolfFaker ||= fake;
      out[p] = fake ? 'seer' : null;
    } else if (role === 'madman') out[p] = rng.float() < pers.fakeRateAsMadman * scale ? 'seer' : null;
    else out[p] = null;
  }
  return out;
}

export interface CoSituation {
  /** 騙りの方針（planFakeClaims）。 */
  readonly fakeAs?: ClaimableRole | null;
  /** 処刑されそうか（騎士の CO の判断）。 */
  readonly threatened?: boolean;
}

/**
 * いま CO するか（仕様 6.4）。占い師は初日、霊能者は対抗が出るか黒が出たら、騎士は吊られそうなときだけ、
 * 人狼・狂人は騙りの方針どおり初日に。すでに CO していれば null。
 */
export function chooseCo(ctx: PolicyContext, situation: CoSituation = {}): ClaimableRole | null {
  const self = ctx.view.self;
  if (activeCos(ctx.board).some((c) => c.by === self)) return null;
  const role = roleOf(ctx);
  const day = ctx.board.day;
  if (role === 'seer') return day >= 1 ? 'seer' : null;
  if (role === 'medium') {
    const rival = activeCos(ctx.board, 'medium').length > 0;
    const black = ctx.view.knowledge.privateResults.some((r) => r.kind === 'medium' && r.result === 'black');
    return rival || black ? 'medium' : null;
  }
  if (role === 'knight') return situation.threatened ? 'knight' : null;
  if ((role === 'werewolf' || role === 'madman') && situation.fakeAs)
    return day >= 1 ? situation.fakeAs : null;
  return null;
}

/** 処刑されそうか（今日の宣言・票で最多かそれに並ぶ）。 */
export function isThreatened(self: PlayerId, ballots: readonly Ballot[]): boolean {
  const { top, max } = tally(ballots);
  return max >= 2 && top.includes(self);
}

// ---- 騙りの結果 ----

/**
 * 偽の占い結果（仕様 6.4）。狂人は村人らしい人に黒、人狼らしい人には白（見立てで人狼度が高い人を庇う）。
 * 人狼は初日は仲間以外に白、その後は村人から疑われている仲間以外に黒か、仲間以外に白。
 */
export function fakeDivine(
  ctx: PolicyContext,
  reported: readonly PlayerId[] = [],
): { target: PlayerId; result: Color } | undefined {
  const done = new Set([...reported, ...resultsBy(ctx.board, ctx.view.self, 'divine').map((r) => r.target)]);
  const pool = others(ctx).filter((p) => !done.has(p) && !activeCos(ctx.board).some((c) => c.by === p));
  if (pool.length === 0) return undefined;
  const role = roleOf(ctx);
  const wolf = ctx.view.truth.result.wolf;
  const notWhite = pool.filter((p) => ctx.view.truth.players[p]?.status !== 'confirmedWhite');
  if (role === 'madman') {
    const suspect = argmax(pool, (p) => wolf[p] ?? 0, ctx.rng)!;
    if ((wolf[suspect] ?? 0) >= 0.5 && ctx.rng.float() < 0.5) return { target: suspect, result: 'white' };
    const target = argmax(notWhite.length ? notWhite : pool, (p) => -(wolf[p] ?? 0), ctx.rng)!;
    return { target, result: 'black' };
  }
  const m = mates(ctx);
  const notMates = pool.filter((p) => !m.has(p));
  const nonMates = notMates.length ? notMates : pool;
  if (ctx.board.day <= 1 || ctx.rng.float() < 0.5)
    return { target: pick(ctx.rng, nonMates), result: 'white' };
  const blackable = nonMates.filter((p) => ctx.view.truth.players[p]?.status !== 'confirmedWhite');
  const target = argmax(
    blackable.length ? blackable : nonMates,
    (p) => ctx.view.cover.result.wolf[p] ?? 0,
    ctx.rng,
  )!;
  return { target, result: 'black' };
}
