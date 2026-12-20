import type { Situation } from '../../content';
import { COMMON_JUDGES } from './common';
import {
  KNIGHT_JUDGES,
  MADMAN_JUDGES,
  MEDIUM_JUDGES,
  SEER_JUDGES,
  VILLAGER_JUDGES,
  WEREWOLF_JUDGES,
} from './roles';
import {
  ADVICE_SERIES,
  seriesOf,
  type AdviceInput,
  type AdviceJudge,
  type AdviceMatch,
  type AdviceSeries,
} from './types';

/**
 * 状況 ID → 判定関数の登録表（ADV-02。PLAN §2.2）。（状況×型×レベル）はちょうど1文なので、
 * アドバイスの選択の中心は「どの状況を選ぶか」になる。判定は ADV-03〜05 で系統ごとに足す。
 */
export const ADVICE_JUDGES: Readonly<Record<string, AdviceJudge>> = {
  ...COMMON_JUDGES,
  ...VILLAGER_JUDGES,
  ...SEER_JUDGES,
  ...MEDIUM_JUDGES,
  ...KNIGHT_JUDGES,
  ...WEREWOLF_JUDGES,
  ...MADMAN_JUDGES,
};

/** 当てはまる状況を強い順に返す。 */
export function matchSituations(
  input: AdviceInput,
  situations: readonly Pick<Situation, 'id'>[],
  judges: Readonly<Record<string, AdviceJudge>> = ADVICE_JUDGES,
): AdviceMatch[] {
  const out: AdviceMatch[] = [];
  for (const s of situations) {
    const judge = judges[s.id];
    const strength = judge?.(input);
    if (strength !== null && strength !== undefined && strength > 0)
      out.push({ situationId: s.id, strength: Math.min(1, strength) });
  }
  return out.sort((a, b) => b.strength - a.strength || (a.situationId < b.situationId ? -1 : 1));
}

export interface AdviceCoverageRow {
  readonly series: AdviceSeries;
  readonly total: number;
  readonly registered: number;
  readonly unregistered: readonly string[];
}

/** 系統ごとの登録の数（GATE-2 で未登録0件を必須にする）。 */
export function adviceSituationCoverage(
  situations: readonly Pick<Situation, 'id'>[],
  judges: Readonly<Record<string, AdviceJudge>> = ADVICE_JUDGES,
): AdviceCoverageRow[] {
  return ADVICE_SERIES.map((series) => {
    const ids = situations.filter((s) => seriesOf(s) === series).map((s) => s.id);
    const unregistered = ids.filter((id) => !Object.hasOwn(judges, id));
    return { series, total: ids.length, registered: ids.length - unregistered.length, unregistered };
  });
}
