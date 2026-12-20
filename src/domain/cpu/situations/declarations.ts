import type { Judge } from './types';
import { claimedRole, divinesOn, myResults, rivals, roleOf, yes } from './helpers';

/** 役職CO（L-015〜L-030）と結果報告（L-031〜L-046）の状況判定（CPU-04）。 */
export const DECLARATION_JUDGES: Readonly<Record<string, Judge>> = {
  // ---- 役職CO ----
  'L-015': (s) =>
    s.intent.claimRole === 'seer' && s.intent.result?.color === 'white'
      ? yes(s.board.day <= 1 ? 1 : 0.6)
      : null,
  'L-016': (s) => (s.intent.claimRole === 'seer' && s.intent.result?.color === 'black' ? yes(1) : null),
  'L-017': (s) => {
    if (s.intent.claimRole !== 'seer') return null;
    const [rival] = rivals(s, 'seer');
    return rival !== undefined ? yes(0.9, { target: rival }) : null;
  },
  'L-018': (s) => (s.intent.claimRole === 'seer' && s.board.day >= 2 && !s.intent.result ? yes(0.8) : null),
  'L-019': (s) => (s.intent.claimRole === 'medium' && s.intent.result ? yes(1) : null),
  'L-020': (s) => {
    if (s.intent.claimRole !== 'medium') return null;
    const [rival] = rivals(s, 'medium');
    return rival !== undefined ? yes(0.9, { target: rival }) : null;
  },
  'L-021': (s) => (s.intent.claimRole === 'knight' ? yes(1) : null),
  'L-022': (s) => {
    if (s.intent.claimRole !== 'knight') return null;
    const last = s.view.knowledge.privateResults.filter((r) => r.kind === 'guard').at(-1);
    return last ? yes(0.7, { target: last.target }) : null;
  },
  'L-023': (s) =>
    roleOf(s) === 'madman' && s.events.finalDay && s.intent.category === 'roleCo' ? yes(0.8) : null,
  'L-024': (s) =>
    roleOf(s) === 'werewolf' && s.events.powerPlay && s.intent.category === 'roleCo' ? yes(1) : null,
  'L-025': (s) => (s.intent.utterance === 'coWithdraw' ? yes(1) : null),
  'L-026': (s) => (s.intent.utterance === 'nonCo' ? yes(1) : null),
  'L-027': (s) => (s.intent.utterance === 'nonCo' && roleOf(s) === 'knight' ? yes(0.8) : null),
  'L-028': (s) =>
    s.intent.category === 'roleCo' &&
    !s.intent.claimRole &&
    s.board.day <= 1 &&
    rivals(s, 'seer').length === 0
      ? yes(0.7)
      : null,
  'L-029': (s) =>
    s.intent.category === 'roleCo' &&
    !s.intent.claimRole &&
    s.events.executed !== undefined &&
    rivals(s, 'medium').length === 0
      ? yes(0.6)
      : null,
  'L-030': (s) => (s.intent.category === 'roleCo' && !s.intent.claimRole ? yes(0.3) : null),

  // ---- 結果報告 ----
  'L-031': (s) => (s.intent.result?.kind === 'divine' && s.intent.result.color === 'white' ? yes(0.5) : null),
  'L-032': (s) => {
    const r = s.intent.result;
    if (r?.kind !== 'divine' || r.color !== 'white') return null;
    return s.board.relations.some((x) => x.to === r.target && x.type === 'suspect') ? yes(0.8) : null;
  },
  'L-033': (s) => {
    const r = s.intent.result;
    if (r?.kind !== 'divine' || r.color !== 'white') return null;
    return divinesOn(s, r.target).some((d) => d.by !== s.view.self && d.result === 'white') ? yes(0.9) : null;
  },
  'L-034': (s) => {
    const r = s.intent.result;
    if (r?.kind !== 'divine' || r.color !== 'white') return null;
    return (s.view.truth.players[r.target]?.evidence.length ?? 0) > 0 ? yes(0.6) : null;
  },
  'L-035': (s) => {
    const r = s.intent.result;
    if (r?.kind !== 'divine' || r.color !== 'white') return null;
    const prev = myResults(s, 'divine').find((x) => x.result === 'white');
    return prev ? yes(0.7, { target2: prev.target }) : null;
  },
  'L-036': (s) => (s.intent.result?.kind === 'divine' && s.intent.result.color === 'black' ? yes(0.5) : null),
  'L-037': (s) => {
    const r = s.intent.result;
    if (r?.kind !== 'divine' || r.color !== 'black') return null;
    return divinesOn(s, r.target).some((d) => d.by !== s.view.self && d.result === 'white') ? yes(0.9) : null;
  },
  'L-038': (s) => {
    const r = s.intent.result;
    if (r?.kind !== 'divine' || r.color !== 'black') return null;
    const defended = s.board.relations.find(
      (x) => x.from === r.target && x.type === 'defend' && x.to !== s.view.self && x.to !== r.target,
    );
    return defended ? yes(0.8, { target2: defended.to }) : null;
  },
  'L-039': (s) => {
    const r = s.intent.result;
    if (r?.kind !== 'divine' || r.color !== 'black') return null;
    return myResults(s, 'divine').some((x) => x.result === 'black') ? yes(0.9) : null;
  },
  'L-040': (s) =>
    s.intent.result?.kind === 'divine' && s.intent.result.color === 'black' && s.board.day >= 2
      ? yes(0.55)
      : null,
  'L-041': (s) => (s.intent.result?.kind === 'medium' && s.intent.result.color === 'white' ? yes(0.5) : null),
  'L-042': (s) => (s.intent.result?.kind === 'medium' && s.intent.result.color === 'black' ? yes(0.5) : null),
  'L-043': (s) => {
    const r = s.intent.result;
    if (r?.kind !== 'medium' || r.color !== 'white') return null;
    const black = divinesOn(s, r.target).find((d) => d.result === 'black');
    return black ? yes(0.9, { target2: black.by }) : null;
  },
  'L-044': (s) => {
    const r = s.intent.result;
    if (r?.kind !== 'medium' || r.color !== 'black') return null;
    const black = divinesOn(s, r.target).find((d) => d.result === 'black');
    return black ? yes(0.9, { target2: black.by }) : null;
  },
  'L-045': (s) =>
    s.intent.utterance === 'guardReport' && claimedRole(s) === 'knight' && s.intent.target !== undefined
      ? yes(1)
      : null,
  'L-046': (s) =>
    s.intent.category === 'resultReport' && claimedRole(s) === 'knight' && !s.intent.result ? yes(0.3) : null,
};
