import { activeCos, type Board } from '../board';
import { CLAIMABLE_ROLES, type ClaimableRole, type Color, type Knowledge, type PlayerId } from '../types';

/** 推理の前提（盤面と知識から取り出した、内訳の条件に使うものだけ）。 */
export interface Premises {
  readonly players: readonly PlayerId[];
  readonly alive: ReadonlySet<PlayerId>;
  /** 役職ごとの CO 者（撤回していない CO と、結果や護衛の申告をした人）。 */
  readonly claimants: Readonly<Record<ClaimableRole, readonly PlayerId[]>>;
  /** 本物の占い師なら正しいはずの結果（by → 結果）。 */
  readonly divineResults: ReadonlyMap<PlayerId, readonly Result[]>;
  readonly mediumResults: ReadonlyMap<PlayerId, readonly Result[]>;
  /** 襲撃された人（人狼ではない）。 */
  readonly attacked: ReadonlySet<PlayerId>;
  /** ゲームが続いている前提を使うか（終わった盤面では使わない）。 */
  readonly requireContinuing: boolean;
}

export interface Result {
  readonly target: PlayerId;
  readonly result: Color;
}

function group(
  results: readonly { by: PlayerId; target: PlayerId; result: Color }[],
): Map<PlayerId, Result[]> {
  const map = new Map<PlayerId, Result[]>();
  for (const r of results) map.set(r.by, [...(map.get(r.by) ?? []), { target: r.target, result: r.result }]);
  return map;
}

/** 盤面から推理の前提を取り出す（オラクルと高速版で共通）。 */
export function premisesOf(board: Board): Premises {
  const claim = (role: ClaimableRole, extra: Iterable<PlayerId>): PlayerId[] => {
    const set = new Set<PlayerId>(activeCos(board, role).map((c) => c.by));
    for (const p of extra) set.add(p);
    return board.players.filter((p) => set.has(p));
  };
  const divine = board.results.filter((r) => r.kind === 'divine');
  const medium = board.results.filter((r) => r.kind === 'medium');
  const claimants = {
    seer: claim(
      'seer',
      divine.map((r) => r.by),
    ),
    medium: claim(
      'medium',
      medium.map((r) => r.by),
    ),
    knight: claim(
      'knight',
      board.guardClaims.map((g) => g.by),
    ),
  } satisfies Record<ClaimableRole, PlayerId[]>;
  return {
    players: board.players,
    alive: new Set(board.players.filter((p) => board.status[p]?.alive)),
    claimants,
    divineResults: group(divine),
    mediumResults: group(medium),
    attacked: new Set(board.deaths.filter((d) => d.cause === 'attack').map((d) => d.target)),
    requireContinuing: board.phase !== 'ended',
  };
}

export function emptyClaimTruth(premises: Premises): Record<ClaimableRole, Record<PlayerId, number>> {
  const out = {} as Record<ClaimableRole, Record<PlayerId, number>>;
  for (const r of CLAIMABLE_ROLES) {
    out[r] = {};
    for (const p of premises.claimants[r]) out[r][p] = 0;
  }
  return out;
}

/** 知識のうち、本人だけが知る本当の結果。 */
export function privateChecks(knowledge: Knowledge): { divine: Result[]; medium: Result[] } {
  const divine: Result[] = [];
  const medium: Result[] = [];
  for (const r of knowledge.privateResults) {
    if (r.kind === 'divine') divine.push({ target: r.target, result: r.result });
    else if (r.kind === 'medium') medium.push({ target: r.target, result: r.result });
  }
  return { divine, medium };
}
