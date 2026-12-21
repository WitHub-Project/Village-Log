import type { Advice, AdviceType, AdvicesContent, RulesContent } from '../content';
import type { Finding } from '../inference/contradictions';

type FindingId = Finding['id'];
import type { RankFn, ScoringConfig } from '../ports/witcore';
import { fillAdvice } from './fill';
import { matchSituations } from './situations/registry';
import type { AdviceInput } from './situations/types';

/**
 * アドバイスの選択（ADV-07。設計 7.2、仕様 5.6、F-11）。
 * 役職・段階・レベル（GAP-16）・当てはまる状況・使わない条件で絞り、要素を計算して
 * 採点エンジン（witcore の rank）で「整理・質問・主張」から1文ずつ選ぶ。
 */
export type AdviceFeature = 'situation' | 'scene' | 'action' | 'contradiction' | 'recent';

/** 要素の重み（rules.v1.json の adviceWeights。設計 7.2 の初期値・仮）。 */
export type AdviceWeights = RulesContent['adviceWeights'];
export const DEFAULT_ADVICE_WEIGHTS: AdviceWeights = {
  situation: 0.4,
  similarity: 0.3,
  pendingAction: 0.2,
  contradiction: 0.1,
  recentlyShown: -0.5,
};

/** 採点エンジンに渡す設定（型ごとに1文、最大3文）。 */
export function adviceScoring(w: AdviceWeights = DEFAULT_ADVICE_WEIGHTS): ScoringConfig<AdviceFeature> {
  return {
    weights: {
      situation: w.situation,
      scene: w.similarity,
      action: w.pendingAction,
      contradiction: w.contradiction,
      recent: w.recentlyShown,
    },
    groupBy: 'type',
    perGroup: 1,
    total: 3,
  };
}

/** 同じ文を減点する時間（5分。rules.v1.json の recentWindowMs）。 */
export const RECENT_MS = 5 * 60 * 1000;

/** 利用者のレベル（GAP-16: 初心者は初心者＋共通、中級者は中級者＋共通）。 */
export type UserLevel = 'beginner' | 'intermediate';

/** まだしていない行動を促す状況（投票先の宣言・質問への答え・CO・結果の報告など）。 */
export const ACTION_SITUATIONS: ReadonlySet<string> = new Set([
  'C08',
  'C26',
  'C27',
  'C28',
  'V03',
  'F01',
  'F02',
  'F03',
  'M01',
  'M02',
  'M03',
  'W07',
  'X02',
]);

/** 矛盾に触れる状況と、その矛盾の ID（付録B.1・INF-08）。 */
export const CONTRADICTION_SITUATIONS: Readonly<Record<string, readonly FindingId[]>> = {
  C03: ['C-01'],
  C04: ['C-01', 'C-02'],
  C05: ['C-01'],
  C10: ['C-10'],
  C13: ['C-03', 'C-04', 'C-05', 'C-06'],
  C14: ['C-07'],
  C18: ['C-08'],
  C22: ['C-09'],
  F07: ['C-05'],
};

/** 理由タグ（要素の日本語）。状況の一致は状況タグそのものを使う。 */
const FACTOR_TAG: Record<Exclude<AdviceFeature, 'situation' | 'recent'>, string> = {
  scene: '話の流れ',
  action: 'まだしていない行動',
  contradiction: '矛盾',
};

export interface AdviceRequest {
  readonly input: AdviceInput;
  readonly nameOf: (p: AdviceInput['you']) => string;
  readonly level: UserLevel;
  /** いまの時刻（ミリ秒）。 */
  readonly now: number;
  /** これまでに出した文（文 ID と時刻）。 */
  readonly shown?: readonly { readonly adviceId: string; readonly at: number }[];
  /** 直近3発言と、状況の想定場面の近さ（0〜1。埋め込みがなければ渡さない）。 */
  readonly sceneSimilarity?: (situationId: string) => number;
  readonly rank: RankFn;
  readonly seed: number;
  /** 配信データの重みと減点の時間（なければ初期値）。 */
  readonly weights?: AdviceWeights;
  readonly recentMs?: number;
}

export interface SelectedAdvice {
  readonly advice: Advice;
  readonly type: AdviceType;
  /** 差し込みを埋めた文。 */
  readonly text: string;
  readonly plain: boolean;
  readonly score: number;
  /** なぜこの文か（状況タグと要素）。 */
  readonly reasons: readonly string[];
}

export interface AdviceCandidate {
  readonly advice: Advice;
  readonly text: string;
  readonly plain: boolean;
  readonly features: Readonly<Record<AdviceFeature, number>>;
}

/** 絞り込み（役職・段階・レベル・当てはまる状況・使わない条件）と要素の計算。 */
export function adviceCandidates(content: AdvicesContent, req: AdviceRequest): AdviceCandidate[] {
  const { input } = req;
  const strength = new Map(
    matchSituations(input, content.situations).map((m) => [m.situationId, m.strength]),
  );
  const levels = new Set(['common', req.level]);
  const findings = new Set(input.findings.map((f) => f.id));
  const out: AdviceCandidate[] = [];
  for (const advice of content.advices) {
    const situation = strength.get(advice.situationId);
    if (situation === undefined) continue;
    if (advice.role !== 'all' && advice.role !== input.role) continue;
    if (!input.stages.includes(advice.stage)) continue;
    if (!levels.has(advice.level)) continue;
    const filled = fillAdvice(advice, { input, nameOf: req.nameOf });
    if (!filled) continue;
    const recent = (req.shown ?? []).some(
      (s) => s.adviceId === advice.id && req.now - s.at < (req.recentMs ?? RECENT_MS),
    );
    out.push({
      advice,
      text: filled.text,
      plain: filled.plain,
      features: {
        situation,
        scene: Math.max(0, Math.min(1, req.sceneSimilarity?.(advice.situationId) ?? 0)),
        action: ACTION_SITUATIONS.has(advice.situationId) ? 1 : 0,
        contradiction: (CONTRADICTION_SITUATIONS[advice.situationId] ?? []).some((id) => findings.has(id))
          ? 1
          : 0,
        recent: recent ? 1 : 0,
      },
    });
  }
  return out;
}

const TYPE_ORDER: Record<UserLevel, readonly AdviceType[]> = {
  // 初心者は質問型を先頭に（仕様 5.6）
  beginner: ['ask', 'organize', 'assert'],
  intermediate: [],
};

/** 型ごとに1文（最大3文）を選ぶ。 */
export function selectAdvices(content: AdvicesContent, req: AdviceRequest): SelectedAdvice[] {
  const cands = adviceCandidates(content, req);
  const byId = new Map(cands.map((c) => [c.advice.id, c]));
  const tags = new Map(content.situations.map((s) => [s.id, s.tag]));
  const ranked = req.rank(
    cands.map((c) => ({ id: c.advice.id, group: c.advice.type, features: c.features })),
    adviceScoring(req.weights),
    req.seed,
  );
  const picked = ranked.map((r): SelectedAdvice => {
    const c = byId.get(r.id)!;
    const reasons = [
      tags.get(c.advice.situationId) ?? c.advice.situationId,
      ...r.topFactors.filter((f): f is keyof typeof FACTOR_TAG => f in FACTOR_TAG).map((f) => FACTOR_TAG[f]),
    ];
    return { advice: c.advice, type: c.advice.type, text: c.text, plain: c.plain, score: r.score, reasons };
  });
  const order = TYPE_ORDER[req.level];
  if (order.length === 0) return picked;
  return [...picked].sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
}
