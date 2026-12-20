import type {
  ClaimableRole,
  Color,
  DeathCause,
  Fact,
  FactEntry,
  FactId,
  Phase,
  PlayerId,
  RelationType,
  Role,
} from '../types';
import { effectiveEntries, type FactLog } from './log';

export interface PlayerStatus {
  readonly alive: boolean;
  readonly death?: { readonly cause: DeathCause; readonly day: number };
}

export interface CoRecord {
  readonly factId: FactId;
  readonly by: PlayerId;
  readonly role: Role;
  readonly day: number;
  /** 撤回した日（別の役職を名乗り直したときも撤回として扱う）。 */
  readonly withdrawnDay?: number;
}

export interface ResultRecord {
  readonly factId: FactId;
  readonly kind: 'divine' | 'medium';
  readonly by: PlayerId;
  readonly target: PlayerId;
  readonly result: Color;
  readonly day: number;
}

export interface TargetRecord {
  readonly factId: FactId;
  readonly day: number;
  readonly by: PlayerId;
  readonly target: PlayerId;
}

export interface VoteRecord extends TargetRecord {
  readonly runoff: boolean;
}

export interface RelationRecord {
  readonly factId: FactId;
  readonly day: number;
  readonly from: PlayerId;
  readonly to: PlayerId;
  readonly type: RelationType;
}

export interface DeathRecord {
  readonly factId: FactId;
  readonly target: PlayerId;
  readonly cause: DeathCause;
  readonly day: number;
}

/** ある人がある人について、意見を変えた記録（C-08・特徴「理由のない意見の変更」）。 */
export interface OpinionChange {
  readonly factId: FactId;
  readonly day: number;
  readonly from: PlayerId;
  readonly to: PlayerId;
  readonly before: Stance;
  readonly after: Stance;
}

export type Stance = 'positive' | 'negative';

export interface PlayerStats {
  /** 発言回数。 */
  readonly talks: number;
  /** 他の人の名前を出した回数。 */
  readonly mentions: number;
  /** 他の人から名前を出された回数。 */
  readonly mentioned: number;
  /** 意見を変えた回数。 */
  readonly opinionChanges: number;
}

/** 盤面（設計 4.1・仕様 5.1）。確定した事実だけを畳み込んだもの。 */
export interface Board {
  readonly players: readonly PlayerId[];
  readonly day: number;
  readonly phase: Phase;
  readonly status: Readonly<Record<PlayerId, PlayerStatus>>;
  readonly cos: readonly CoRecord[];
  readonly nonCo: readonly { readonly factId: FactId; readonly by: PlayerId; readonly day: number }[];
  readonly results: readonly ResultRecord[];
  readonly guardClaims: readonly TargetRecord[];
  readonly declarations: readonly TargetRecord[];
  readonly votes: readonly VoteRecord[];
  readonly relations: readonly RelationRecord[];
  readonly deaths: readonly DeathRecord[];
  readonly stats: Readonly<Record<PlayerId, PlayerStats>>;
  /** 最新の意見（stances[from][to]）。 */
  readonly stances: Readonly<Record<PlayerId, Readonly<Record<PlayerId, Stance>>>>;
  readonly opinionChanges: readonly OpinionChange[];
  /** 畳み込んだ事実の ID（ログの順）。 */
  readonly applied: readonly FactId[];
}

const ZERO_STATS: PlayerStats = { talks: 0, mentions: 0, mentioned: 0, opinionChanges: 0 };

/** 誰も死んでいない、事実のない盤面。 */
export function emptyBoard(players: readonly PlayerId[]): Board {
  const status: Record<PlayerId, PlayerStatus> = {};
  const stats: Record<PlayerId, PlayerStats> = {};
  for (const p of players) {
    status[p] = { alive: true };
    stats[p] = ZERO_STATS;
  }
  return {
    players: [...players],
    day: 0,
    phase: 'setup',
    status,
    cos: [],
    nonCo: [],
    results: [],
    guardClaims: [],
    declarations: [],
    votes: [],
    relations: [],
    deaths: [],
    stats,
    stances: {},
    opinionChanges: [],
    applied: [],
  };
}

function stanceOf(type: RelationType): Stance | undefined {
  switch (type) {
    case 'suspect':
    case 'object':
      return 'negative';
    case 'defend':
    case 'agree':
      return 'positive';
    default:
      return undefined;
  }
}

function bump(
  stats: Readonly<Record<PlayerId, PlayerStats>>,
  p: PlayerId,
  patch: (s: PlayerStats) => PlayerStats,
) {
  return { ...stats, [p]: patch(stats[p] ?? ZERO_STATS) };
}

/** 確定した事実を1件、盤面に足す（純粋関数）。 */
export function applyFact(board: Board, id: FactId, fact: Fact): Board {
  const b = { ...board, applied: [...board.applied, id] };
  switch (fact.kind) {
    case 'phase':
      return { ...b, day: fact.day, phase: fact.phase };
    case 'co': {
      const cos = board.cos.map((c) =>
        c.by === fact.by && c.withdrawnDay === undefined ? { ...c, withdrawnDay: fact.day } : c,
      );
      return { ...b, cos: [...cos, { factId: id, by: fact.by, role: fact.role, day: fact.day }] };
    }
    case 'coWithdraw':
      return {
        ...b,
        cos: board.cos.map((c) =>
          c.by === fact.by && c.withdrawnDay === undefined ? { ...c, withdrawnDay: fact.day } : c,
        ),
      };
    case 'nonCo':
      return { ...b, nonCo: [...board.nonCo, { factId: id, by: fact.by, day: fact.day }] };
    case 'divine':
    case 'medium':
      return {
        ...b,
        results: [
          ...board.results,
          {
            factId: id,
            kind: fact.kind,
            by: fact.by,
            target: fact.target,
            result: fact.result,
            day: fact.day,
          },
        ],
      };
    case 'guardClaim':
      return {
        ...b,
        guardClaims: [...board.guardClaims, { factId: id, day: fact.day, by: fact.by, target: fact.target }],
      };
    case 'voteDeclare':
      return {
        ...b,
        declarations: [
          ...board.declarations,
          { factId: id, day: fact.day, by: fact.by, target: fact.target },
        ],
      };
    case 'vote':
      return {
        ...b,
        votes: [
          ...board.votes,
          { factId: id, day: fact.day, by: fact.by, target: fact.target, runoff: fact.runoff },
        ],
      };
    case 'execute':
    case 'attack':
    case 'suddenDeath': {
      if (board.status[fact.target]?.alive === false) {
        return {
          ...b,
          deaths: [...board.deaths, { factId: id, target: fact.target, cause: fact.kind, day: fact.day }],
        };
      }
      return {
        ...b,
        status: {
          ...board.status,
          [fact.target]: { alive: false, death: { cause: fact.kind, day: fact.day } },
        },
        deaths: [...board.deaths, { factId: id, target: fact.target, cause: fact.kind, day: fact.day }],
      };
    }
    case 'relation': {
      const relations = [
        ...board.relations,
        { factId: id, day: fact.day, from: fact.from, to: fact.to, type: fact.type },
      ];
      const stance = stanceOf(fact.type);
      if (!stance) return { ...b, relations };
      const prev = board.stances[fact.from]?.[fact.to];
      const stances = { ...board.stances, [fact.from]: { ...board.stances[fact.from], [fact.to]: stance } };
      if (prev === undefined || prev === stance) return { ...b, relations, stances };
      return {
        ...b,
        relations,
        stances,
        opinionChanges: [
          ...board.opinionChanges,
          { factId: id, day: fact.day, from: fact.from, to: fact.to, before: prev, after: stance },
        ],
        stats: bump(board.stats, fact.from, (s) => ({ ...s, opinionChanges: s.opinionChanges + 1 })),
      };
    }
    case 'talk': {
      const others = [...new Set(fact.mentions)].filter((m) => m !== fact.by);
      let stats = bump(board.stats, fact.by, (s) => ({
        ...s,
        talks: s.talks + 1,
        mentions: s.mentions + others.length,
      }));
      for (const m of others) stats = bump(stats, m, (s) => ({ ...s, mentioned: s.mentioned + 1 }));
      return { ...b, stats };
    }
    case 'retract':
      return board;
  }
}

/** 事実ログから盤面を作り直す。 */
export function buildBoard(players: readonly PlayerId[], log: FactLog): Board {
  return effectiveEntries(log).reduce((b, e) => applyFact(b, e.id, e.fact), emptyBoard(players));
}

/**
 * ログに1件足したあとの盤面を、その1件の前の盤面から求める（増分更新）。
 * 末尾に確定した事実が足されただけなら1件だけ畳み込み、取り消し・確定・却下のときは作り直す。
 */
export function advanceBoard(board: Board, log: FactLog, entry: FactEntry): Board {
  const last = log[log.length - 1];
  if (last?.id === entry.id && entry.status === 'confirmed' && entry.fact.kind !== 'retract')
    return applyFact(board, entry.id, entry.fact);
  return buildBoard(board.players, log);
}

// ---- 盤面への問い合わせ ----

export function isAlive(board: Board, p: PlayerId): boolean {
  return board.status[p]?.alive ?? false;
}

export function alivePlayers(board: Board): PlayerId[] {
  return board.players.filter((p) => isAlive(board, p));
}

/** 撤回していない CO。役職を指定すればその役職だけ。 */
export function activeCos(board: Board, role?: Role): CoRecord[] {
  return board.cos.filter((c) => c.withdrawnDay === undefined && (role === undefined || c.role === role));
}

/** その人がいま名乗っている役職。 */
export function claimedRole(board: Board, p: PlayerId): Role | undefined {
  return activeCos(board).find((c) => c.by === p)?.role;
}

/** 名乗っている能力者（占い師・霊能者・騎士）ごとの CO 者。 */
export function claimants(board: Board, role: ClaimableRole): PlayerId[] {
  return activeCos(board, role).map((c) => c.by);
}

export function resultsBy(board: Board, by: PlayerId, kind?: 'divine' | 'medium'): ResultRecord[] {
  return board.results.filter((r) => r.by === by && (kind === undefined || r.kind === kind));
}

/** その日の投票（決選かどうかで分ける）。同じ人が複数回投票した記録があれば最後のものを使う。 */
export function votesOn(board: Board, day: number, runoff = false): VoteRecord[] {
  const last = new Map<PlayerId, VoteRecord>();
  for (const v of board.votes) if (v.day === day && v.runoff === runoff) last.set(v.by, v);
  return [...last.values()];
}

/** その日の投票先の宣言（最後のもの）。 */
export function declarationsOn(board: Board, day: number): TargetRecord[] {
  const last = new Map<PlayerId, TargetRecord>();
  for (const d of board.declarations) if (d.day === day) last.set(d.by, d);
  return [...last.values()];
}

/**
 * その日の朝に襲撃がなかった（平和な朝）か。襲撃の事実の日は、犠牲者を発表した朝の日とする。
 * その日の朝にまだ達していなければ undefined。
 */
export function isPeacefulMorning(board: Board, day: number): boolean | undefined {
  if (day < 1 || board.day < day) return undefined;
  if (board.day === day && (board.phase === 'setup' || board.phase === 'night0')) return undefined;
  return !board.deaths.some((d) => d.cause === 'attack' && d.day === day);
}
