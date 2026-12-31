import { activeCos, isAlive, type Board } from '../board';
import type { Difficulty } from '../content';
import {
  buildTable,
  premisesOf,
  weighInference,
  type EnumerationTable,
  type WeighedInference,
  type WeightOptions,
} from '../inference';
import type { ClaimableRole, Knowledge, PlayerId, Regulation } from '../types';
import { lineExtras, profileOf } from './difficulty';

/**
 * CPU の見立て（仕様 6.4、設計 6.4・7.3。CPU-01）。列挙の表は全 CPU で共有し、
 * CPU ごとに変えるのは「自分だけが知る情報で捨てる組」と L_j だけにする。
 * 人狼の CPU は、本当の見立てと「仲間を知らない村人としての見立て」（話す内容はこちらに合わせる）の両方を持つ。
 */
export interface CpuView {
  readonly self: PlayerId;
  readonly knowledge: Knowledge;
  /** 本当の見立て（自分の知識すべてで）。 */
  readonly truth: WeighedInference;
  /** 本物だとみんなの前で言った占い師（最後に言った人）。 */
  readonly vouched?: PlayerId | undefined;
  /** その占い師が白を出した人（言ったことと合わせるため、投票先に選びにくい）。 */
  readonly vouchedWhites?: readonly PlayerId[] | undefined;
  /** 表向きの見立て（人狼は仲間を知らない村人として。狂人は mark がいちばん怪しいものとして。ほかは truth と同じ）。 */
  readonly cover: WeighedInference;
  /** 狂人が、疑ってみせて票を入れる人（中級と上級）。 */
  readonly mark?: PlayerId | undefined;
}

/** 話すときの見立て。人狼と狂人は、本当の見立てを見せない。 */
export const faceOf = (view: CpuView): WeighedInference =>
  view.knowledge.role === 'werewolf' || view.knowledge.role === 'madman' ? view.cover : view.truth;

export interface ViewOptions extends Omit<WeightOptions, 'table' | 'useFeatures'> {
  /** 初級は特徴を使わず確定情報だけで推理する（仕様 6.6）。 */
  readonly difficulty?: Difficulty;
  /**
   * 名乗ったのが1人だけで、ほかの人が話しても対抗が出なかった役職（ADR 0024）。
   * 本物が別にいれば対抗しているはずなので、「本物は潜伏している」内訳をさらに軽くする。
   */
  readonly settledRoles?: readonly ClaimableRole[];
  /** 本物だとみんなの前で言った占い師（最後に言った人）。 */
  readonly vouched?: PlayerId;
  /** きょう最後に怪しいと言った人（引っこめていなければ）。 */
  readonly accused?: PlayerId;
  /** 偽物だとみんなの前で言った占い師（本物だと言い直していなければ。日をまたいでも残る）。 */
  readonly disowned?: ReadonlySet<PlayerId>;
}

/**
 * 本物だと言った占い師と、その白先の、人狼の重みに掛ける数（CPU-17）。言った手前、その人を疑ったり、次の日に別の人を本物だと
 * 言ったりしにくくなる。黒の結果や確定情報が反対を示せば、それには勝てない。
 */
export const VOUCHED_FACTOR = 0.2;

/**
 * きょう最後に怪しいと言った人の、人狼の重みに掛ける数（CPU-17）。わずかな差で見立てが入れ替わっただけなら、言ったとおりの
 * 人に入れる。そのあとに出た結果や発言で大きく変われば、それに従う。
 * 人狼には掛けない。疑う相手から仲間を外しているので、掛けると人狼の票がそろい、村の票が人狼に入りにくくなった。人狼が
 * 言ったことと違う人に入れるのは、村の手がかりとして残す。
 */
export const ACCUSED_FACTOR = 1.5;

/**
 * 本物だと言った占い師が白を出した人（CPU-17）。本物でないと分かる結果が出ていれば（霊能で黒・結果が霊能と逆・自分に黒）
 * 空にして、考えを変えられるようにする。白を出された対抗の占い師は、偽物として吊ってよいので入れない。
 */
export function whitesOf(
  board: Board,
  self: PlayerId | undefined,
  seer: PlayerId | undefined,
): readonly PlayerId[] {
  if (seer === undefined) return [];
  const said = board.results.filter((r) => r.kind === 'divine' && r.by === seer);
  const refuted = board.results.some(
    (m) =>
      m.kind === 'medium' &&
      ((m.target === seer && m.result === 'black') ||
        said.some((r) => r.target === m.target && r.result !== m.result)),
  );
  if (refuted || said.some((r) => r.target === self && r.result === 'black')) return [];
  const rivals = new Set(activeCos(board, 'seer').map((c) => c.by));
  return said
    .filter((r) => r.result === 'white' && r.target !== self && !rivals.has(r.target))
    .map((r) => r.target);
}

/**
 * 偽物だと見た占い師だけが黒を出した人の、人狼の重みに掛ける数（CPU-17）。CPU 同士の対戦では、処刑された占い師の黒先が人狼の割合は、
 * 生きている人の平均より低かった。黒の分を打ち消すだけ（ほかの人と同じ見立てに戻す）では、言ったことと違う投票が多く残った。
 */
export const DISOWNED_FACTOR = 0.2;

/**
 * 偽物だと見た占い師だけが黒を出した人（CPU-17）。偽物だと見たとは、そう言った・疑った・前の日までに票を入れたこと。
 * 本物だと言った占い師は入れない。その占い師の結果が霊能と合っていれば、考えを変えられるように数えない。
 * 占い師を名乗る人は、対抗として吊ってよいので入れない。名乗った占い師が1人だけなら、本物とみて黒を信じる。
 */
export function disownedBlacksOf(
  board: Board,
  self: PlayerId | undefined,
  said: ReadonlySet<PlayerId> | undefined,
  vouched: PlayerId | undefined,
): readonly PlayerId[] {
  const seers = new Set(board.cos.filter((c) => c.role === 'seer').map((c) => c.by));
  if (self === undefined || seers.size < 2) return [];
  const divined = board.results.filter((r) => r.kind === 'divine');
  const disowned = (seer: PlayerId) =>
    seer !== vouched &&
    seer !== self &&
    (said?.has(seer) === true ||
      board.votes.some((v) => v.by === self && v.target === seer && v.day < board.day) ||
      board.relations.some((r) => r.from === self && r.to === seer && r.type === 'suspect')) &&
    !divined.some(
      (r) =>
        r.by === seer &&
        board.results.some((m) => m.kind === 'medium' && m.target === r.target && m.result === r.result),
    );
  const givers = new Map<PlayerId, PlayerId[]>();
  for (const r of divined)
    if (r.result === 'black' && r.target !== self && !seers.has(r.target))
      givers.set(r.target, [...(givers.get(r.target) ?? []), r.by]);
  return [...givers].filter(([, by]) => by.every(disowned)).map(([p]) => p);
}

/**
 * CPU の見立てだけで使う、特徴の倍率（ADR 0024）。CPU 同士の自動対戦で、特徴が人狼とそれ以外に付いた割合の比を測り、
 * 控えめに寄せた。意見の変更と同調だけの人は、実際には人狼に多くなかったので数えない。
 * 画面に出す推理とリアル支援は、これまでどおり配信データ（rules.v1.json）の倍率を使う。
 */
export const CPU_FEATURES: WeightOptions['features'] = {
  defendedBlack: { multiplier: 3 },
  lateVoteChange: { multiplier: 1.6 },
  quiet: { multiplier: 1.05 },
  unexplainedFlip: { multiplier: 1 },
  followerOnly: { multiplier: 1 },
  votedWithBlack: { multiplier: 1.8 },
  earlySuspectedBlack: { multiplier: 0.5 },
  lineWithBlack: { multiplier: 1.4 },
};

/** 対抗が出なかった役職の、潜伏の重みに掛ける数（ADR 0024）。騎士は対抗せずに隠れ続けることがあるので弱める。 */
export const UNCONTESTED_FACTOR: Readonly<Record<ClaimableRole, number>> = {
  seer: 0.05,
  medium: 0.02,
  knight: 0.3,
};

/** 対抗が出なかった役職を軽くした、潜伏の重み。 */
export function settledWeights(
  weights: WeightOptions['hiddenRoleWeights'],
  settled: readonly ClaimableRole[] = [],
): WeightOptions['hiddenRoleWeights'] {
  if (settled.length === 0) return weights;
  const out: Partial<Record<ClaimableRole, number>> = { ...weights };
  for (const r of settled) out[r] = (out[r] ?? 1) * UNCONTESTED_FACTOR[r];
  return out;
}

/** 人狼が村人として振る舞うときの知識（仲間を知らない）。 */
export function coverKnowledge(k: Knowledge): Knowledge {
  if (k.role !== 'werewolf' || k.self === undefined) return k;
  return { self: k.self, role: 'villager', privateResults: [] };
}

/** 狂人が疑ってみせる人の、ほかの人との差（オッズの比）。 */
const MARK_LEAD = 1.5;
/** これより人狼らしくない人は、みんなから見ても白い。疑ってみせると、狂人だと分かってしまう。 */
const MARK_FLOOR = 0.05;

/**
 * 狂人が、疑ってみせて票を入れる人（CPU-17）。自分が黒を出した人、きょう怪しいと言った人、なければ村人らしい人のうち、
 * 白いと分かっていない人。自分が白を出した人と、本物だと言った占い師とその白先は選ばない。
 */
function markOf(
  board: Board,
  self: PlayerId,
  truth: WeighedInference,
  avoid: ReadonlySet<PlayerId>,
  accused: PlayerId | undefined,
): PlayerId | undefined {
  const wolf = (p: PlayerId) => truth.result.wolf[p] ?? 0;
  const mine = board.results.filter((r) => r.by === self && r.kind === 'divine');
  const said = (color: 'white' | 'black') =>
    new Set(mine.filter((r) => r.result === color).map((r) => r.target));
  const [whites, blacks] = [said('white'), said('black')];
  // 同じくらいの人が並んだら、自分の次の席から選ぶ（席の早い人に偏らないように）
  const at = board.players.indexOf(self);
  const seats = [...board.players.slice(at + 1), ...board.players.slice(0, at)];
  const pool = seats.filter((p) => isAlive(board, p) && !avoid.has(p) && !whites.has(p));
  const black = pool.find((p) => blacks.has(p));
  if (black !== undefined) return black;
  if (accused !== undefined && pool.includes(accused)) return accused;
  const gray = pool.filter((p) => wolf(p) >= MARK_FLOOR && wolf(p) < 1);
  return gray.reduce<PlayerId | undefined>(
    (best, p) => (best === undefined || wolf(p) < wolf(best) - 1e-9 ? p : best),
    undefined,
  );
}

/** 1体の見立て。 */
export function cpuView(
  board: Board,
  regulation: Regulation,
  knowledge: Knowledge,
  opts: ViewOptions,
  table: EnumerationTable = buildTable(premisesOf(board), regulation),
): CpuView {
  const profile = profileOf(opts.difficulty);
  const hiddenRoleWeights = settledWeights(opts.hiddenRoleWeights, opts.settledRoles);
  const weight: WeightOptions = {
    ...opts,
    table,
    features: CPU_FEATURES,
    useFeatures: profile.useFeatures,
    ...(hiddenRoleWeights ? { hiddenRoleWeights } : {}),
  };
  const { vouched } = opts;
  const stance: Record<PlayerId, number> =
    vouched !== undefined ? { [vouched]: Math.log(VOUCHED_FACTOR) } : {};
  const vouchedWhites = whitesOf(board, knowledge.self, vouched);
  for (const p of vouchedWhites) stance[p] = Math.log(VOUCHED_FACTOR);
  for (const p of disownedBlacksOf(board, knowledge.self, opts.disowned, vouched))
    stance[p] = Math.min(stance[p] ?? 0, Math.log(DISOWNED_FACTOR));
  if (
    opts.accused !== undefined &&
    !(knowledge.role === 'werewolf' || (knowledge.role === 'madman' && profile.madmanTargetsWhites))
  )
    stance[opts.accused] = (stance[opts.accused] ?? 0) + Math.log(ACCUSED_FACTOR);
  // 上級はライン分析で補う（怪しい人とラインがある人を怪しむ）
  const weigh = (k: Knowledge, own: Readonly<Record<PlayerId, number>> = stance) => {
    const base = weighInference(board, k, regulation, { ...weight, extraLogMultipliers: own });
    if (!profile.useLines) return base;
    const extra = lineExtras(board, base);
    for (const [p, x] of Object.entries(own) as [PlayerId, number][]) extra[p] = (extra[p] ?? 0) + x;
    return weighInference(board, k, regulation, { ...weight, extraLogMultipliers: extra });
  };
  const truth = weigh(knowledge);
  const coverK = coverKnowledge(knowledge);
  let cover = coverK === knowledge ? truth : weigh(coverK);
  let mark: PlayerId | undefined;
  if (knowledge.role === 'madman' && profile.madmanTargetsWhites) {
    const avoid = new Set([...(vouched !== undefined ? [vouched] : []), ...vouchedWhites]);
    mark = markOf(board, knowledge.self!, truth, avoid, opts.accused);
    if (mark !== undefined) {
      const { wolf } = truth.result;
      const odds = (p: PlayerId) => {
        const w = Math.min(0.99, Math.max(0.01, wolf[p] ?? 0));
        return w / (1 - w);
      };
      const top = Math.max(...board.players.filter((p) => p !== mark && isAlive(board, p)).map(odds));
      const lift = Math.log((top * MARK_LEAD) / odds(mark));
      if (lift > 0) cover = weigh(knowledge, { ...stance, [mark]: (stance[mark] ?? 0) + lift });
    }
  }
  return {
    self: knowledge.self!,
    knowledge,
    truth,
    cover,
    ...(mark !== undefined ? { mark } : {}),
    ...(vouched !== undefined ? { vouched, vouchedWhites } : {}),
  };
}

/** 全 CPU の見立て（表を1回だけ作って共有する）。 */
export function cpuViews(
  board: Board,
  regulation: Regulation,
  knowledge: Readonly<Record<PlayerId, Knowledge>>,
  cpus: readonly PlayerId[],
  opts: ViewOptions,
  table: EnumerationTable = buildTable(premisesOf(board), regulation),
): Record<PlayerId, CpuView> {
  const out: Record<PlayerId, CpuView> = {};
  for (const p of cpus) {
    const k = knowledge[p];
    if (k === undefined) throw new Error(`知識のない CPU: ${p}`);
    out[p] = cpuView(board, regulation, k, opts, table);
  }
  return out;
}
