import type { CpuLineCategory } from '../content';
import type { Personality } from '../types';
import type { Cue } from './situations';

/**
 * 性格ごとの話し方のくせ（仕様 6.5 の性格、付録B.3。CPU-18・ADR 0037）。
 * 言い回しと、発言の多さ・疑うしきい値・騙る割合は配信データの性格の数値が決める。ここは、
 * どんな話題を出すか・どう反応するか・言い合いで引くか・同じ場面でどの文を選びやすいか、を決める。
 * どれも重みと好みだけで、その場に合わない文を言わせることはない（合うかどうかは状況判定が決める）。
 */
export interface Temperament {
  /** 自分から出す話題の重みの倍率（書いていないものは1）。 */
  readonly topics: Readonly<Partial<Record<Topic, number>>>;
  /** 直前の発言への反応したさの倍率（書いていないものは react）。 */
  readonly reacts: Readonly<Partial<Record<Cue['act'], number>>>;
  readonly react: number;
  /** 疑いを言われたり、反論されたりしたときの、返したさの倍率。 */
  readonly retort: number;
  /** 同じ2人の言い合いを切り上げるまでの数。 */
  readonly exchanges: number;
  /** 人の疑いを聞いて、乗る前に理由を聞く割合（理由を言わない疑いのとき）。 */
  readonly asksReason: number;
  /** 自分の考えが決まっていないとき、やわらかく受け止める割合。 */
  readonly nods: number;
  /** セットごとの選びやすさ（状況判定の強さに足す）。 */
  readonly tastes: Readonly<Record<string, number>>;
}

/** 自分から出す話題。invite は、静かな人（あなたを含む）に声をかけること。 */
export type Topic = CpuLineCategory | 'invite';

const BASE: Readonly<Record<Personality, Temperament>> = {
  // やわらかく相手を気づかう: 庇い、静かな人に声をかけ、言い合いを長引かせない
  calm: {
    topics: { suspect: 0.7, defend: 2.2, invite: 2, chat: 1.4, summarize: 0.8, lineAnalysis: 0.6 },
    react: 1,
    reacts: { object: 1.3, answer: 1.2, hold: 2, proposeProgress: 1.4, summarize: 1.8, truthAnalysis: 1.3 },
    retort: 0.8,
    exchanges: 4,
    asksReason: 0.2,
    nods: 0.35,
    tastes: {
      'L-048': 0.1,
      'L-050': 0.2,
      'L-077': 0.2,
      'L-078': -0.3,
      'L-090': 0.15,
      'L-092': 0.1,
      'L-184': 0.3,
      'L-253': 0.2,
    },
  },
  // 言い切って場を引っぱる: 疑い、進め方を決め、言い返す。迷いは見せない
  bold: {
    topics: {
      suspect: 1.5,
      proposeProgress: 2.2,
      requestTarget: 1.8,
      truthAnalysis: 1.2,
      defend: 0.7,
      invite: 0.6,
      summarize: 0.6,
      hold: 0.15,
      chat: 0.4,
    },
    react: 1,
    reacts: { suspect: 1.2, defend: 1.4, object: 1.4, hold: 0, summarize: 0.6 },
    retort: 1.3,
    exchanges: 8,
    asksReason: 0.3,
    nods: 0,
    tastes: {
      'L-047': 0.3,
      'L-048': -0.4,
      'L-050': -0.2,
      'L-077': -0.3,
      'L-078': 0.15,
      'L-087': -0.2,
      'L-174': 0.2,
      'L-181': 0.2,
      'L-203': -0.4,
      'L-260': 0.2,
    },
  },
  // 根拠を確かめてから話す: 質問・整理・考察が多く、理由のない疑いには乗らない
  careful: {
    topics: {
      question: 1.8,
      truthAnalysis: 1.4,
      lineAnalysis: 2,
      breakdownAnalysis: 2,
      summarize: 2.2,
      hold: 1.3,
      chat: 0.2,
    },
    react: 0.9,
    reacts: { suspect: 1.2, proposeProgress: 0.8, truthAnalysis: 0.9, summarize: 0.8 },
    retort: 1,
    exchanges: 6,
    asksReason: 0.9,
    nods: 0,
    tastes: {
      'L-063': -0.4,
      'L-077': -0.3,
      'L-128': 0.2,
      'L-187': 0.1,
      'L-188': 0.1,
      'L-203': 0.2,
      'L-238': 0.2,
      'L-260': -0.4,
    },
  },
  // 明るく反応が大きい: 人の話によく反応し、雑談と勘の話が多い。整理は人に任せる
  chatty: {
    topics: {
      chat: 2.2,
      invite: 1.6,
      question: 1.2,
      defend: 1.3,
      summarize: 0.4,
      breakdownAnalysis: 0.4,
      lineAnalysis: 0.6,
      hold: 0.5,
    },
    react: 1.2,
    reacts: { co: 1.6, divineReport: 1.5, mediumReport: 1.5, answer: 1.5 },
    retort: 1.1,
    exchanges: 6,
    asksReason: 0.3,
    nods: 0.15,
    tastes: { 'L-063': 0.3, 'L-203': -0.1, 'L-245': 0.2, 'L-252': 0.2, 'L-260': 0.2 },
  },
};

type Nuance = Partial<Temperament>;

/** 同じ性格でも、キャラの副題（characters.v1.json の subtitle）で少し違う。topics は性格の倍率に掛け、ほかは置き換える。 */
const NUANCES: Readonly<Record<string, Nuance>> = {
  // 穏やか: 人を気づかう（ヤマト・ハル）／人に合わせる（ヒナ）
  Gentle: { topics: { defend: 1.4, invite: 1.3 } },
  Mild: {
    topics: { suspect: 0.7, hold: 1.6, proposeProgress: 0.5 },
    reacts: { proposeProgress: 1.6, summarize: 2.2, truthAnalysis: 1.6, voteDeclare: 1.3 },
    nods: 0.6,
    exchanges: 2,
  },
  // 強気: 攻める（レン・ルイ）／仕切る（ガク）
  Aggressive: { topics: { suspect: 1.4, question: 1.2 }, retort: 1.5, exchanges: 10 },
  Bold: { topics: { suspect: 0.8, proposeProgress: 1.6, requestTarget: 1.6, summarize: 2 } },
  // 慎重: 確かめる（ソウ・ミオ）／整理する（ケイ・サヤ）
  Cautious: { topics: { question: 1.4, hold: 1.4, summarize: 0.6 } },
  Prudent: { topics: { summarize: 1.4, lineAnalysis: 1.4, breakdownAnalysis: 1.4, hold: 0.6 } },
  // おしゃべり（ユウマ・アリス）
  Stylish: {},
};

/** 副題を知っているか（配信データに副題が増えたときに気づくため）。 */
export const knowsSubtitle = (subtitle: string): boolean => Object.hasOwn(NUANCES, subtitle);

/** その人の話し方のくせ。副題がないか、知らない副題なら性格だけで決める。 */
export function temperamentOf(personality: Personality, subtitle?: string): Temperament {
  const base = BASE[personality];
  const nuance = subtitle !== undefined && knowsSubtitle(subtitle) ? NUANCES[subtitle]! : {};
  const topics: Partial<Record<Topic, number>> = { ...base.topics };
  for (const [k, v] of Object.entries(nuance.topics ?? {}) as [Topic, number][])
    topics[k] = (topics[k] ?? 1) * v;
  return { ...base, ...nuance, topics, reacts: { ...base.reacts, ...nuance.reacts } };
}

/** 直前の発言への反応したさの倍率。 */
export const reactFactor = (t: Temperament, act: Cue['act']): number => t.reacts[act] ?? t.react;
