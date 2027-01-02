import { activeCos, alivePlayers, resultsBy, type Board } from '../board';
import type { Difficulty, PersonalityParams } from '../content';
import { chance, pick, shuffle, type Rng } from '../gm/rng';
import { tally, type Ballot } from '../rules/progress';
import {
  type ClaimableRole,
  type Color,
  type NightAction,
  type PlayerId,
  type Regulation,
  type Role,
} from '../types';
import { isFinalDay, remainingExecutions } from '../rules/victory';
import { profileOf } from './difficulty';
import { temperamentOf, type Temperament } from './temperament';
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
  /** 話し方のくせ（なければ性格から決める）。 */
  readonly temperament?: Temperament;
}

export const temperOf = (ctx: PolicyContext): Temperament =>
  ctx.temperament ?? temperamentOf(ctx.personality.id);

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

/** 自分がみんなに言った占い・霊能の結果で、いま生きている人。 */
function myReported(ctx: PolicyContext, result: Color): PlayerId[] {
  const alive = new Set(alivePlayers(ctx.board));
  return resultsBy(ctx.board, ctx.view.self)
    .filter((r) => r.result === result && alive.has(r.target))
    .map((r) => r.target);
}

// ---- 投票 ----

/**
 * きょう名乗った、対抗も黒もない霊能者 CO と騎士 CO。ほかに入れる人がいれば、票を入れない。
 * - 霊能者: 本物がほかにいれば次の日までに対抗が出るので、1日待ってから決める。聞かずに吊ると、本物の結果まで失う（CPU-17）
 * - 騎士: 吊られそうになって名乗った人。対抗せずに隠れる本物もいるので、聞き入れる割合は難易度で変える。
 *   次の日からは、また見立てどおりに見る（襲われないまま残る騙りが、吊られないままにならないように）
 */
function sparedClaims(ctx: PolicyContext): ReadonlySet<PlayerId> {
  const { board } = ctx;
  const fresh = (role: 'medium' | 'knight'): PlayerId[] => {
    const cos = activeCos(board, role);
    if (cos.length !== 1 || cos[0]!.day !== board.day) return [];
    const { by } = cos[0]!;
    return board.results.some((r) => r.target === by && r.result === 'black') ? [] : [by];
  };
  const knights = fresh('knight').filter(() => chance(ctx.rng, profileOf(ctx.difficulty).heedsKnight));
  return new Set([...fresh('medium'), ...knights]);
}

/** 宣言した人に入れてよい、いちばん怪しい人との差。これより離れたら、話を聞いて変えたことにする。 */
const KEEP_DECLARED = 0.1;

/** いちばん怪しい人。きょう自分が宣言した人と差がなければ、宣言どおりにする（同点のたびに選び直さない）。 */
function keepDeclared(
  ctx: PolicyContext,
  ballots: readonly Ballot[],
  pool: readonly PlayerId[],
  score: (p: PlayerId) => number,
): PlayerId | undefined {
  const declared = ballots.find((b) => b.by === ctx.view.self)?.target;
  if (declared !== undefined && pool.includes(declared)) {
    const top = Math.max(...pool.map(score));
    if (score(declared) >= top - KEEP_DECLARED) return declared;
  }
  return argmax(pool, score, ctx.rng);
}

/**
 * 人狼以外を処刑すれば勝てる日に、人狼が票をまとめる相手（CPU-17）。人狼は仲間とみんなの宣言を知っているので、
 * 人狼以外でいちばん票の多い人に全員で入れれば、人狼より票が多くなるかを数える。足りないとき・もう2票以上離れているときは undefined。
 * 人狼どうしで同じ人になるように、並んだら怪しく見えている人、次に席の順で決める。
 */
function closingVote(
  ctx: PolicyContext,
  ballots: readonly Ballot[],
  pool: readonly PlayerId[],
): PlayerId | undefined {
  const alive = alivePlayers(ctx.board);
  const wolves = new Set([ctx.view.self, ...mates(ctx)].filter((p) => alive.includes(p)));
  if (!isFinalDay(alive.length, wolves.size)) return undefined;
  const count = (list: readonly Ballot[], p: PlayerId) => list.filter((b) => b.target === p).length;
  const most = (list: readonly Ballot[], of: readonly PlayerId[]) =>
    Math.max(0, ...of.map((p) => count(list, p)));
  const rivals = alive.filter((p) => !wolves.has(p) && pool.includes(p));
  // 1票差だと、宣言を変える人がいればひっくり返る
  if (most(ballots, rivals) > most(ballots, [...wolves]) + 1) return undefined;
  const theirs = ballots.filter((b) => !wolves.has(b.by));
  const top = most(theirs, rivals);
  if (top === 0 || top + wolves.size <= most(theirs, [...wolves])) return undefined;
  const cover = ctx.view.cover.result.wolf;
  return rivals
    .filter((p) => count(theirs, p) === top)
    .reduce((a, b) => ((cover[b] ?? 0) > (cover[a] ?? 0) + EPS ? b : a));
}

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
  const all = others(ctx).filter((p) => !candidates || candidates.includes(p));
  const spared = sparedClaims(ctx);
  const open = all.filter((p) => !spared.has(p));
  const pool = open.length ? open : all;
  const role = roleOf(ctx);
  const truth = ctx.view.truth.result.wolf;
  const cover = ctx.view.cover.result.wolf;
  const profile = profileOf(ctx.difficulty);
  const declared = ballots.find((b) => b.by === ctx.view.self)?.target;
  if (role === 'werewolf' && profile.wolvesCloseOut) {
    const closing = closingVote(ctx, ballots, pool);
    if (closing !== undefined) return closing;
  }
  // 騙りの占い師は、自分が黒と言った人に入れる（入れないと偽物だと見抜かれる。初級の騙りは気にしない。ADR 0024）
  if ((role === 'werewolf' || role === 'madman') && profile.fakersStayTrue) {
    const mine = myReported(ctx, 'black').filter((p) => pool.includes(p) && !mates(ctx).has(p));
    if (mine.length) return argmax(mine, (p) => cover[p] ?? 0, ctx.rng);
  }
  // 初級の人狼は仲間を守らず、村人のふりの見立てのまま入れる
  if (role === 'werewolf' && !profile.wolvesProtectMates)
    return keepDeclared(ctx, ballots, pool, (p) => cover[p] ?? 0);
  if (role === 'werewolf') {
    const m = mates(ctx);
    const { top, max } = tally(ballots);
    // 吊られそうな仲間には合わせる。ただし、もう宣言していれば、仲間に半分より多い票が集まったときだけ
    // （宣言と違う投票は目立つ。ADR 0025）
    const doomed =
      max >= 2 && top.length === 1 && m.has(top[0]!) && pool.includes(top[0]!) ? top[0] : undefined;
    const promised = declared !== undefined && pool.includes(declared) ? declared : undefined;
    if (doomed !== undefined && (promised === undefined || max * 2 > ballots.length)) return doomed;
    if (promised !== undefined) return promised;
    const notMates = pool.filter((p) => !m.has(p));
    // 上級は仲間と票を分ける: 仲間が上限まで入れた人は、自分の票がなくても吊れそう（2票以上の差で先頭）なら避ける。
    // 票が要るときは合わせる
    const mateVotes = new Map<PlayerId, number>();
    const votes = new Map<PlayerId, number>();
    for (const b of ballots) {
      votes.set(b.target, (votes.get(b.target) ?? 0) + 1);
      if (m.has(b.by)) mateVotes.set(b.target, (mateVotes.get(b.target) ?? 0) + 1);
    }
    const safelyAhead = (p: PlayerId) => {
      const mine = votes.get(p) ?? 0;
      const rival = Math.max(0, ...[...votes].filter(([q]) => q !== p).map(([, n]) => n));
      return mine - rival >= 3;
    };
    const cap = profile.wolfVoteCap;
    const split = cap > 0 ? notMates.filter((p) => (mateVotes.get(p) ?? 0) < cap || !safelyAhead(p)) : [];
    const choices = split.length ? split : notMates.length ? notMates : pool;
    return argmax(choices, (p) => cover[p] ?? 0, ctx.rng);
  }
  const stands = (p: PlayerId) => p === ctx.view.vouched || ctx.view.vouchedWhites?.includes(p) === true;
  // 初級の狂人は白い人を狙わず、村人と同じ見立てで入れる
  if (role === 'madman' && profile.madmanTargetsWhites) {
    // 本物だと言った占い師と、その白先に入れると、言ったことと合わない
    const rest = pool.filter((p) => !stands(p));
    // 疑ってみせた人に入れる（怪しい人を疑いながら白い人に入れると、狂人だと分かる）
    const { mark } = ctx.view;
    if (mark !== undefined && rest.includes(mark))
      return declared !== undefined && rest.includes(declared) ? declared : mark;
    return keepDeclared(ctx, ballots, rest.length ? rest : pool, (p) => -(truth[p] ?? 0));
  }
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
  // 初級は迷ったら投票宣言の多い人に寄せる（あなたの宣言にもついてくる）
  const crowd = (p: PlayerId) =>
    // 本物だと言った占い師と、その白先への票には、つられない
    profile.followCrowd > 0 && ballots.length && !stands(p)
      ? (profile.followCrowd * ballots.filter((b) => b.target === p).length) / ballots.length
      : 0;
  return keepDeclared(ctx, ballots, pool, (p) => (truth[p] ?? 0) + crowd(p));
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

/** 護衛先: 本物らしい占い師、本物らしい霊能者、なければ確白の人。連続ガードの制限を守る（previousGuard）。 */
export function chooseGuard(ctx: PolicyContext, previousGuard?: PlayerId): PlayerId | undefined {
  const blocked = (p: PlayerId) => !ctx.regulation.consecutiveGuard && p === previousGuard;
  const pool = others(ctx).filter((p) => !blocked(p));
  const truth = ctx.view.truth.claimTruth.seer;
  const seers = pool.filter((p) => (truth[p] ?? 0) >= 0.5);
  if (seers.length) return argmax(seers, (p) => truth[p] ?? 0, ctx.rng);
  const mediums = ctx.view.truth.claimTruth.medium;
  const real = pool.filter((p) => (mediums[p] ?? 0) >= 0.5);
  if (real.length) return argmax(real, (p) => mediums[p] ?? 0, ctx.rng);
  const whites = pool.filter((p) => ctx.view.truth.players[p]?.status === 'confirmedWhite');
  if (whites.length) return argmax(whites, () => 0, ctx.rng);
  return argmax(
    pool,
    (p) => Math.max(truth[p] ?? 0, mediums[p] ?? 0) - (ctx.view.truth.result.wolf[p] ?? 0),
    ctx.rng,
  );
}

/**
 * 最初の護衛の夜に、騎士が守っていそうな人（CPU-17）。村から見て本物らしい占い師、いなければ霊能者。
 * 同じ人を続けて守れない決まりなら、この夜に守らせておけば、次の夜は守れない。名乗った騎士が死んでいれば、守る人はいない。
 */
export function guardedFirst(ctx: PolicyContext): PlayerId | undefined {
  const { board, regulation } = ctx;
  if (regulation.consecutiveGuard || regulation.roles.knight === 0 || board.day !== 1) return undefined;
  if (board.cos.some((c) => c.role === 'knight' && board.status[c.by]?.alive === false)) return undefined;
  const { seer, medium } = ctx.view.cover.claimTruth;
  for (const truth of [seer, medium]) {
    const trusted = others(ctx).filter((p) => (truth[p] ?? 0) >= 0.5);
    if (trusted.length) return trusted.reduce((a, b) => (truth[b]! > truth[a]! ? b : a));
  }
  return undefined;
}

/** この夜の襲撃で、守られていそうな人を避けるか（上級の半分。いつも避けると、騎士に読まれる）。 */
export const dodgesGuard = (rng: Rng, difficulty?: Difficulty): boolean =>
  chance(rng, profileOf(difficulty).dodgesGuard);

/**
 * 襲撃の希望点（人狼1体分）: 本物らしい占い師・霊能者、確白、自分たちを疑う人を優先する。仲間と自分は0。
 * avoid は、守られていそうなので避ける人（guardedFirst）で、これも0。
 * GM は人狼全員の希望点を合計して襲撃先を決める（combineAttack）。
 */
export function attackWishes(ctx: PolicyContext, avoid?: PlayerId): Record<PlayerId, number> {
  const m = mates(ctx);
  const wolves = new Set([ctx.view.self, ...m]);
  const cover = ctx.view.cover;
  // 中級・上級は、仲間を知っている見立てで真贋を読む（仲間に白を出した人は偽物、残った1人は本物など。ADR 0024）
  const claims = profileOf(ctx.difficulty).wolvesReadClaims ? ctx.view.truth.claimTruth : cover.claimTruth;
  const out: Record<PlayerId, number> = {};
  for (const p of others(ctx)) {
    if (m.has(p)) continue;
    if (p === avoid) {
      out[p] = 0;
      continue;
    }
    const suspicion = ctx.board.relations.filter(
      (r) => r.from === p && wolves.has(r.to) && r.type === 'suspect',
    ).length;
    out[p] =
      2 * (claims.seer[p] ?? 0) +
      1 * (claims.medium[p] ?? 0) +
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
  difficulty: Difficulty | ((p: PlayerId) => Difficulty | undefined) = 'normal',
): Record<PlayerId, ClaimableRole | null> {
  const scaleOf = (p: PlayerId) =>
    profileOf(typeof difficulty === 'function' ? difficulty(p) : difficulty).fakeRateScale;
  const out: Record<PlayerId, ClaimableRole | null> = {};
  let wolfFaker = false;
  const players = Object.keys(roles) as PlayerId[];
  for (const p of shuffle(
    rng,
    players.filter((q) => personalities[q] !== undefined),
  )) {
    const role = roles[p]!;
    const pers = personalities[p]!;
    const scale = scaleOf(p);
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
  /** 処刑されそうか（騎士と霊能者の CO の判断）。 */
  readonly threatened?: boolean;
  /** その日の何ラウンド目か（1から）。 */
  readonly round?: number;
  /** 騙る人狼が、初日の1ラウンド目は様子を見るか（waitsToFake。ゲームの初めに決める）。 */
  readonly waits?: boolean;
}

/** 騙る人狼が様子を見てから名乗るか（難易度の割合で決める）。 */
export const waitsToFake = (rng: Rng, difficulty?: Difficulty): boolean =>
  chance(rng, profileOf(difficulty).wolfWaitsToFake);

/**
 * 黒を出された仲間は庇わない（庇うと、自分も人狼だと見抜かれる。初級は気にしない。ADR 0024）。
 * 仲間でない人は、庇ってよいかを見立てで決めるので、ここでは止めない。
 */
export const coversMate = (ctx: PolicyContext, p: PlayerId): boolean =>
  mates(ctx).has(p) &&
  (!profileOf(ctx.difficulty).wolvesProtectMates ||
    !ctx.board.results.some((r) => r.target === p && r.result === 'black'));

/**
 * いま CO するか（仕様 6.4）。占い師は初日、霊能者は対抗が出るか黒が出たら（結果を持って吊られそうなときも）、騎士は吊られそうなときだけ、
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
    const results = ctx.view.knowledge.privateResults.filter((r) => r.kind === 'medium');
    if (rival || results.some((r) => r.result === 'black')) return 'medium';
    // 吊られそうなときは、結果（白でも）を持っていれば名乗る。黙って吊られると、村は対抗のいない役職者を失う（ADR 0024）
    return situation.threatened && results.length > 0 ? 'medium' : null;
  }
  // 騎士は吊られそうなときと、ほかの人が騎士を名乗ったときだけ名乗る
  if (role === 'knight')
    return situation.threatened || activeCos(ctx.board, 'knight').length > 0 ? 'knight' : null;
  if ((role === 'werewolf' || role === 'madman') && situation.fakeAs && day >= 1) {
    // 中級・上級の人狼は、騙りの占い師が増えすぎないように1ラウンド様子を見て、本物に対抗が出ていないときだけ名乗る
    // （人狼と狂人が2人とも騙ると、占い師 CO から順に吊られて人狼が1人見つかる。ADR 0024）
    if (role === 'werewolf' && situation.waits && situation.round !== undefined) {
      if (day > 1 || situation.round <= 1) return null;
      return activeCos(ctx.board, situation.fakeAs).length <= 1 ? situation.fakeAs : null;
    }
    return situation.fakeAs;
  }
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
  const mine = resultsBy(ctx.board, ctx.view.self, 'divine');
  // 初級の騙りは、ときどき前に占った人へ逆の結果を出す（C-03。確定情報だけでも偽物と分かる）
  const again = mine.filter(
    (r) => ctx.board.status[r.target]?.alive !== false && !reported.includes(r.target),
  );
  if (again.length && chance(ctx.rng, profileOf(ctx.difficulty).blunderRate)) {
    const r = pick(ctx.rng, again);
    return { target: r.target, result: r.result === 'black' ? 'white' : 'black' };
  }
  const done = new Set([...reported, ...mine.map((r) => r.target)]);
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
