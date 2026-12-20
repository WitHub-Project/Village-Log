import { DEFAULT_LINE_WEIGHTS, topLines } from '../../inference/lines';
import { remainingExecutions } from '../../rules/victory';
import { alivePlayers } from '../../board/board';
import {
  attackedToday,
  coCount,
  day,
  declaredToday,
  findingIds,
  has,
  leadingTargets,
  others,
  peacefulToday,
  relationsToday,
  resultsToday,
  suspectedToday,
  talking,
  villageSide,
} from './helpers';
import type { AdviceJudge } from './types';

/** 共通の状況 C01〜C31（ADV-03。付録B.1）。 */
export const COMMON_JUDGES: Readonly<Record<string, AdviceJudge>> = {
  // 序盤の方針
  C01: (s) => (has(s, 'firstDay') ? (s.board.cos.length === 0 ? 0.6 : 0.3) : null),
  // 占い CO の人数
  C02: (s) => (coCount(s, 'seer') === 1 ? 0.6 : null),
  C03: (s) => (coCount(s, 'seer') === 2 ? 0.8 : null),
  C04: (s) => (coCount(s, 'seer') >= 3 ? 0.9 : null),
  C05: (s) => (coCount(s, 'medium') >= 2 ? 0.8 : null),
  // 自分が疑われている（村側）
  C06: (s) => {
    const n = suspectedToday(s, s.you);
    return villageSide(s) && n > 0 ? Math.min(0.9, 0.5 + 0.1 * n) : null;
  },
  // 発言が少ない人がいる
  C07: (s) => {
    if (!talking(s)) return null;
    const talks = alivePlayers(s.board).map((p) => s.board.stats[p]?.talks ?? 0);
    const avg = talks.reduce((a, b) => a + b, 0) / Math.max(1, talks.length);
    return avg >= 3 && others(s).some((p) => (s.board.stats[p]?.talks ?? 0) <= 1) ? 0.4 : null;
  },
  // 投票先を言っていない
  C08: (s) =>
    (s.clock.phase === 'day' || s.clock.phase === 'vote') && day(s) >= 1 && !declaredToday(s, s.you)
      ? s.clock.phase === 'vote'
        ? 0.6
        : 0.3
      : null,
  C09: (s) => (has(s, 'beforeRunoff') ? 0.9 : null),
  C10: (s) => (has(s, 'finalDay') ? 0.95 : null),
  // 黒が出た・白が出た
  C11: (s) => (resultsToday(s, 'divine').some((r) => r.result === 'black') ? 0.7 : null),
  C12: (s) => (resultsToday(s, 'divine').some((r) => r.result === 'white') ? 0.4 : null),
  // 発言の矛盾（結果の食い違い・偽物と分かる CO・白を出した人を疑う）
  C13: (s) => (['C-03', 'C-04', 'C-05', 'C-06'].some((id) => findingIds(s).has(id as never)) ? 0.7 : null),
  C14: (s) => (findingIds(s).has('C-07') ? 0.7 : null),
  // 朝
  C15: (s) => (has(s, 'morning') && attackedToday(s) ? 0.6 : null),
  C16: (s) => (has(s, 'morning') && day(s) >= 2 && peacefulToday(s) ? 0.7 : null),
  // ライン
  C17: (s) =>
    topLines(s.board, DEFAULT_LINE_WEIGHTS, { limit: 1 }).some((l) => l.weight >= 1.5) ? 0.5 : null,
  C18: (s) => (findingIds(s).has('C-08') ? 0.6 : null),
  // グレラン提案（黒が出ておらず、灰色が多い）
  C19: (s) => {
    const blacks = s.board.results.some((r) => r.result === 'black');
    const grays = Object.values(s.inference.players).filter((a) => a.status === 'estimate').length;
    return day(s) >= 2 && talking(s) && !blacks && grays >= 4 ? 0.35 : null;
  },
  // 進行役がいない（初日で、まだだれも名指ししていない）
  C20: (s) =>
    has(s, 'firstDay') && s.board.relations.length === 0 && s.board.declarations.length === 0 ? 0.3 : null,
  // ローラー提案
  C21: (s) => {
    const seers = coCount(s, 'seer');
    const mediums = coCount(s, 'medium');
    if (!talking(s)) return null;
    if (seers >= 3) return 0.6;
    return mediums >= 2 && remainingExecutions(alivePlayers(s.board).length) > s.regulation.roles.werewolf
      ? 0.5
      : null;
  },
  C22: (s) => (findingIds(s).has('C-09') ? 0.8 : null),
  // 残り人狼数の計算
  C23: (s) => (talking(s) && (day(s) >= 3 || s.board.deaths.length >= 3) ? 0.4 : null),
  // 議論が感情的（疑いと反論が多い）
  C24: (s) =>
    relationsToday(s, 'suspect').length >= 6 && relationsToday(s, 'object').length >= 2 ? 0.4 : null,
  // 話を振られていない
  C25: (s) =>
    talking(s) &&
    s.clock.phase === 'day' &&
    !relationsToday(s).some((r) => r.to === s.you) &&
    s.board.relations.some((r) => r.day === day(s))
      ? 0.3
      : null,
  // 吊られる直前の遺言
  C26: (s) =>
    (s.clock.phase === 'vote' || s.clock.phase === 'runoff') && leadingTargets(s).includes(s.you)
      ? 0.8
      : null,
  // 役職 CO を求められた・質問への答え方
  C27: (s) =>
    relationsToday(s, 'question').some((r) => r.to === s.you) && s.board.cos.some((c) => c.day === day(s))
      ? 0.6
      : null,
  C28: (s) => (relationsToday(s, 'question').some((r) => r.to === s.you) ? 0.6 : null),
  // 推理のまとめ
  C29: (s) => (has(s, 'midgame') && talking(s) ? 0.3 : null),
  // 護衛先をめぐる議論
  C30: (s) => (s.board.guardClaims.length > 0 || coCount(s, 'knight') > 0 ? 0.5 : null),
  // 占い CO がいない
  C31: (s) =>
    talking(s) && s.regulation.roles.seer > 0 && coCount(s, 'seer') === 0 && day(s) >= 1 ? 0.7 : null,
};
