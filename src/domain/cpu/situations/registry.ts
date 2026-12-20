import type { CpuLineCategory, CpuLineSet } from '../../content';
import { DECLARATION_JUDGES } from './declarations';
import {
  BREAKDOWN_JUDGES,
  CHANGE_JUDGES,
  HOLD_JUDGES,
  LINE_JUDGES,
  SUMMARIZE_JUDGES,
  TRUTH_JUDGES,
} from './analysis';
import { ANSWER_JUDGES, OBJECT_JUDGES, QUESTION_JUDGES } from './conversation';
import { EVENT_JUDGES } from './events';
import { AGREE_JUDGES, DEFEND_JUDGES, SUSPECT_JUDGES } from './interpersonal';
import { PROGRESS_JUDGES } from './progress';
import { CHAT_JUDGES, POWER_PLAY_JUDGES, USER_JUDGES } from './reactions';
import { claimedRole, roleAllowed, roleOf } from './helpers';
import type { Judge, SituationCandidate, SituationInput } from './types';

/**
 * 状況判定の登録表（セット ID → 判定。CPU-04）。カテゴリごとの判定は CPU-05〜11 で足す。
 * CPU-16 の時点で、全300セットが登録されていることを必須にする（pnpm situations:coverage --strict）。
 */
export const SITUATION_JUDGES: Readonly<Record<string, Judge>> = {
  ...DECLARATION_JUDGES,
  ...EVENT_JUDGES,
  ...PROGRESS_JUDGES,
  ...SUSPECT_JUDGES,
  ...DEFEND_JUDGES,
  ...AGREE_JUDGES,
  ...QUESTION_JUDGES,
  ...ANSWER_JUDGES,
  ...OBJECT_JUDGES,
  ...SUMMARIZE_JUDGES,
  ...TRUTH_JUDGES,
  ...LINE_JUDGES,
  ...BREAKDOWN_JUDGES,
  ...CHANGE_JUDGES,
  ...HOLD_JUDGES,
  ...CHAT_JUDGES,
  ...USER_JUDGES,
  ...POWER_PLAY_JUDGES,
};

/** カテゴリの既定のセット（当てはまる判定がないときの穴埋め。使える役職を満たす最初のもの）。 */
export const DEFAULT_SETS: Readonly<Record<CpuLineCategory, readonly string[]>> = {
  morningReaction: ['L-002', 'L-001'],
  roleCo: ['L-015', 'L-019', 'L-021', 'L-026'],
  resultReport: ['L-031', 'L-041', 'L-046'],
  voteDeclare: ['L-047'],
  suspect: ['L-077'],
  defend: ['L-089'],
  agree: ['L-100'],
  object: ['L-110'],
  question: ['L-128'],
  answer: ['L-156'],
  proposeProgress: ['L-173'],
  summarize: ['L-190'],
  requestTarget: ['L-195'],
  truthAnalysis: ['L-203'],
  lineAnalysis: ['L-213'],
  breakdownAnalysis: ['L-221'],
  changeOpinion: ['L-229'],
  hold: ['L-237'],
  chat: ['L-254'],
  lastWords: ['L-262', 'L-266'],
  executionReaction: ['L-270'],
  userReaction: ['L-278'],
  gameEnd: ['L-297'],
  powerPlay: ['L-300'],
};

/** 既定の強さ（登録された判定より弱い）。 */
export const FALLBACK_STRENGTH = 0.1;

/**
 * 意図のカテゴリに合うセットのうち、使える役職を満たし、状況判定が当てはまるもの（強い順）。
 * 当てはまるものがなければ、カテゴリの既定のセットを1つ返す。
 */
export function situationCandidates(
  input: SituationInput,
  sets: readonly CpuLineSet[],
  judges: Readonly<Record<string, Judge>> = SITUATION_JUDGES,
): SituationCandidate[] {
  const role = roleOf(input);
  const claimed = claimedRole(input);
  const usable = sets.filter(
    (s) => s.category === input.intent.category && roleAllowed(s.roles, role, claimed),
  );
  const out: SituationCandidate[] = [];
  for (const set of usable) {
    const judge = judges[set.id];
    const match = judge?.(input);
    if (match && match.strength > 0) out.push({ set, match, fallback: false });
  }
  if (out.length === 0)
    for (const id of DEFAULT_SETS[input.intent.category]) {
      const set = usable.find((s) => s.id === id);
      if (set) return [{ set, match: { strength: FALLBACK_STRENGTH }, fallback: true }];
    }
  return out.sort((a, b) => b.match.strength - a.match.strength);
}

export interface CategoryCoverage {
  readonly category: CpuLineCategory;
  readonly total: number;
  readonly registered: number;
  readonly unregistered: readonly string[];
}

/** カテゴリごとの、判定が登録されていないセット。 */
export function situationCoverage(
  sets: readonly CpuLineSet[],
  judges: Readonly<Record<string, Judge>> = SITUATION_JUDGES,
): CategoryCoverage[] {
  const by = new Map<CpuLineCategory, CpuLineSet[]>();
  for (const s of sets) by.set(s.category, [...(by.get(s.category) ?? []), s]);
  return [...by.entries()].map(([category, list]) => {
    const unregistered = list.filter((s) => !Object.hasOwn(judges, s.id)).map((s) => s.id);
    return { category, total: list.length, registered: list.length - unregistered.length, unregistered };
  });
}
