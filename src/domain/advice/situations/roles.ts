import {
  claimants,
  coCount,
  day,
  has,
  leadingTargets,
  mates,
  myClaim,
  myWhites,
  peacefulToday,
  resultsToday,
  suspectedToday,
  talking,
  unreported,
  villageSide,
} from './helpers';
import type { AdviceJudge } from './types';

/**
 * 役職ごとの状況（ADV-04: 村人 V・占い師 F・霊能者 M・騎士 K、ADV-05: 人狼 W・狂人 X）。
 * あなたの役職でないときは当てはまらない（あなたが知っていることだけで判定する）。
 */
const as =
  (role: string, judge: AdviceJudge): AdviceJudge =>
  (s) =>
    s.role === role ? judge(s) : null;

export const VILLAGER_JUDGES: Readonly<Record<string, AdviceJudge>> = {
  V01: as('villager', (s) => (has(s, 'firstDay') ? 0.5 : null)),
  V02: as('villager', (s) => (coCount(s, 'seer') >= 2 ? 0.6 : null)),
  V03: as('villager', (s) =>
    talking(s) && day(s) <= 2 && coCount(s, 'seer') >= 1 && !myClaim(s) ? 0.4 : null,
  ),
  V04: as('villager', (s) =>
    talking(s) && coCount(s, 'seer') >= 1 && coCount(s, 'seer') <= 2 ? 0.35 : null,
  ),
  // 村人陣営のだれでも（占い師・霊能者・騎士も「村人なのに黒」と同じ立場になる）
  V05: (s) =>
    villageSide(s) &&
    s.board.results.some((r) => r.kind === 'divine' && r.target === s.you && r.result === 'black')
      ? 0.95
      : null,
  V06: as('villager', (s) => (coCount(s, 'seer') >= 2 && (day(s) >= 3 || has(s, 'finalDay')) ? 0.6 : null)),
};

export const SEER_JUDGES: Readonly<Record<string, AdviceJudge>> = {
  F01: as('seer', (s) => (myClaim(s) !== 'seer' && talking(s) ? (day(s) <= 1 ? 0.8 : 0.6) : null)),
  F02: as('seer', (s) => (unreported(s, 'divine').some((r) => r.result === 'white') ? 0.8 : null)),
  F03: as('seer', (s) => (unreported(s, 'divine').some((r) => r.result === 'black') ? 0.95 : null)),
  F04: as('seer', (s) => (claimants(s, 'seer').some((p) => p !== s.you) ? 0.8 : null)),
  F05: as('seer', (s) => (myWhites(s).some((p) => suspectedToday(s, p) > 0) ? 0.7 : null)),
  F06: as('seer', (s) => (myClaim(s) === 'seer' && day(s) >= 2 && talking(s) ? 0.4 : null)),
  F07: as('seer', (s) => {
    const whites = new Set(myWhites(s));
    return s.board.results.some(
      (r) => r.kind === 'divine' && r.by !== s.you && r.result === 'black' && whites.has(r.target),
    )
      ? 0.9
      : null;
  }),
};

export const MEDIUM_JUDGES: Readonly<Record<string, AdviceJudge>> = {
  M01: as('medium', (s) =>
    myClaim(s) !== 'medium' && talking(s) && (day(s) >= 2 || coCount(s, 'medium') > 0) ? 0.7 : null,
  ),
  M02: as('medium', (s) => (unreported(s, 'medium').some((r) => r.result === 'white') ? 0.8 : null)),
  M03: as('medium', (s) => (unreported(s, 'medium').some((r) => r.result === 'black') ? 0.95 : null)),
  M04: as('medium', (s) => (claimants(s, 'medium').some((p) => p !== s.you) ? 0.8 : null)),
};

export const KNIGHT_JUDGES: Readonly<Record<string, AdviceJudge>> = {
  K01: as('knight', (s) => (myClaim(s) !== 'knight' && talking(s) ? 0.4 : null)),
  K02: as('knight', (s) => {
    // 護衛の記録の日は、護衛が明けた朝の日（rules/night）
    const guarded = s.knowledge.privateResults.some((r) => r.kind === 'guard' && r.day === day(s));
    return day(s) >= 2 && peacefulToday(s) && guarded ? 0.8 : null;
  }),
  K03: as('knight', (s) => (leadingTargets(s).includes(s.you) || suspectedToday(s, s.you) >= 2 ? 0.8 : null)),
  K04: as('knight', (s) => (coCount(s, 'seer') >= 2 ? 0.6 : null)),
};

export const WEREWOLF_JUDGES: Readonly<Record<string, AdviceJudge>> = {
  W01: as('werewolf', (s) => (has(s, 'firstDay') && !myClaim(s) ? 0.5 : null)),
  W02: as('werewolf', (s) => (mates(s).some((m) => suspectedToday(s, m) > 0) ? 0.7 : null)),
  W03: as('werewolf', (s) =>
    s.board.results.some((r) => r.kind === 'divine' && r.result === 'black' && mates(s).includes(r.target))
      ? 0.85
      : null,
  ),
  W04: as('werewolf', (s) =>
    s.board.results.some((r) => r.kind === 'divine' && r.result === 'black' && r.target === s.you)
      ? 0.95
      : null,
  ),
  W05: as('werewolf', (s) => (suspectedToday(s, s.you) > 0 ? 0.6 : null)),
  W06: as('werewolf', (s) =>
    talking(s) && day(s) <= 2 && !myClaim(s) && coCount(s, 'seer') <= 1 ? 0.35 : null,
  ),
  W07: as('werewolf', (s) => (myClaim(s) === 'seer' ? 0.8 : null)),
  W08: as('werewolf', (s) =>
    s.clock.phase === 'vote' ||
    (talking(s) && resultsToday(s).length + s.board.declarations.filter((d) => d.day === day(s)).length > 0)
      ? 0.4
      : null,
  ),
  W09: as('werewolf', (s) => (has(s, 'finalDay') || day(s) >= 3 ? 0.6 : null)),
  W10: as('werewolf', (s) =>
    claimants(s, 'seer').some((p) => p !== s.you && !mates(s).includes(p)) && talking(s) ? 0.5 : null,
  ),
};

export const MADMAN_JUDGES: Readonly<Record<string, AdviceJudge>> = {
  X01: as('madman', (s) => (talking(s) && day(s) <= 2 && !myClaim(s) ? 0.5 : null)),
  X02: as('madman', (s) => (myClaim(s) === 'seer' ? 0.8 : null)),
  X03: as('madman', (s) => (talking(s) ? 0.4 : null)),
  X04: as('madman', (s) => (has(s, 'finalDay') || day(s) >= 3 ? 0.6 : null)),
  X05: as('madman', (s) =>
    [...claimants(s, 'seer'), ...claimants(s, 'medium')].some((p) => p !== s.you) ? 0.5 : null,
  ),
};
