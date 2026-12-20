import type { Board } from '../board';
import { invariant } from '../shared/assert';
import {
  CLAIMABLE_ROLES,
  ROLES,
  type ClaimableRole,
  type Knowledge,
  type PlayerId,
  type Regulation,
  type Role,
} from '../types';
import { emptyClaimTruth, premisesOf, privateChecks, type Premises, type Result } from './premises';
import type { InferenceOptions, InferenceResult } from './types';

/**
 * 高速な列挙（設計 6.1・6.2。INF-02）。
 *
 * 役職の割り当てを一つずつ作らず、
 * 1. 人狼の組 W（ビットマスク）を列挙し、知識によらない条件（襲撃・ゲームの継続）で先に捨てる
 * 2. W に入らない CO 者（と結果を言った人）にだけ、占い師・霊能者・騎士・狂人・村人を割り当てる（本物の選び方）
 * 3. 残りの人（潜伏している本物と村人）は、組み合わせの数で掛ける
 * の3段で数える。1・2は知識によらないので「表」として作り、CPU ごとの見立て（CPU-01）で共有する。
 * 自分の役職と私的情報は、表を評価するときに当てる。
 */

/** W に入らない人の役職のうち、1人ずつしかいない役職。 */
const SPECIALS = ['seer', 'medium', 'knight', 'madman'] as const;
type Special = (typeof SPECIALS)[number];
const CODE: Record<Role, number> = { villager: 0, seer: 1, medium: 2, knight: 3, madman: 4, werewolf: 5 };
const SPECIAL_BIT: Record<Special, number> = { seer: 1, medium: 2, knight: 4, madman: 8 };

/** 15人まで（W を 32bit 整数のビットマスクで持つ）。 */
export const MAX_ENUMERATION_PLAYERS = 15;

export interface EnumerationTable {
  readonly premises: Premises;
  readonly regulation: Regulation;
  readonly players: readonly PlayerId[];
  readonly index: ReadonlyMap<PlayerId, number>;
  /** CO 者（役職を問わず重複なし。盤面の並び）。 */
  readonly claimants: readonly PlayerId[];
  /** CO 者ごとの名乗った役職。 */
  readonly claimSets: readonly (readonly ClaimableRole[])[];
  /** 知識によらない条件を通った人狼の組。 */
  readonly wolfSets: Int32Array;
  /** 項（W と CO 者の割り当ての組）の数。 */
  readonly termCount: number;
  /** 項ごとの W の番号（wolfSets の添字）。 */
  readonly termWolfSet: Int32Array;
  /** 項ごとの、残りの人（潜伏）の集合。 */
  readonly termFree: Int32Array;
  /** 項ごとの、残りの人に配る1人役職（SPECIAL_BIT の和）。 */
  readonly termFreeRoles: Uint8Array;
  /** 項ごとの CO 者の役職（CODE。添字は 項 × CO者数 ＋ CO者の番号）。 */
  readonly termClaimRoles: Uint8Array;
}

function popcount(x: number): number {
  let c = 0;
  while (x) {
    x &= x - 1;
    c++;
  }
  return c;
}

/** n 人から k 人を選ぶ組を、ビットマスクで順に呼ぶ（Gosper の方法）。 */
function forEachCombination(n: number, k: number, fn: (mask: number) => void): void {
  if (k === 0) {
    fn(0);
    return;
  }
  if (k > n) return;
  let mask = (1 << k) - 1;
  const limit = 1 << n;
  while (mask < limit) {
    fn(mask);
    const c = mask & -mask;
    const r = mask + c;
    mask = (((r ^ mask) >>> 2) / c) | r;
  }
}

function maskOf(index: ReadonlyMap<PlayerId, number>, players: Iterable<PlayerId>): number {
  let m = 0;
  for (const p of players) {
    const i = index.get(p);
    if (i !== undefined) m |= 1 << i;
  }
  return m;
}

function resultMasks(index: ReadonlyMap<PlayerId, number>, results: readonly Result[] | undefined) {
  let black = 0;
  let white = 0;
  for (const r of results ?? []) {
    const i = index.get(r.target);
    if (i === undefined) continue;
    if (r.result === 'black') black |= 1 << i;
    else white |= 1 << i;
  }
  return { black, white };
}

/** 盤面とレギュレーションから、知識によらない列挙の表を作る。 */
export function buildTable(premises: Premises, regulation: Regulation): EnumerationTable {
  const players = premises.players;
  const n = players.length;
  invariant(n <= MAX_ENUMERATION_PLAYERS, `列挙は${MAX_ENUMERATION_PLAYERS}人まで（${n}人）`);
  const total = ROLES.reduce((s, r) => s + regulation.roles[r], 0);
  invariant(total === n, `役職の合計（${total}）と人数（${n}）が違う`);
  for (const r of SPECIALS) invariant(regulation.roles[r] <= 1, `${r} は1人まで`);

  const index = new Map(players.map((p, i) => [p, i]));
  const claimSetMap = new Map<PlayerId, ClaimableRole[]>();
  for (const r of CLAIMABLE_ROLES)
    for (const p of premises.claimants[r]) claimSetMap.set(p, [...(claimSetMap.get(p) ?? []), r]);
  const claimants = players.filter((p) => claimSetMap.has(p));
  const claimSets = claimants.map((p) => claimSetMap.get(p)!);
  const claimMask = maskOf(index, claimants);
  const C = claimants.length;
  const claimBit = claimants.map((p) => 1 << index.get(p)!);
  const seerChecks = claimants.map((p) => resultMasks(index, premises.divineResults.get(p)));
  const mediumChecks = claimants.map((p) => resultMasks(index, premises.mediumResults.get(p)));

  const attackedMask = maskOf(index, premises.attacked);
  const aliveMask = maskOf(index, premises.alive);
  const aliveCount = popcount(aliveMask);
  const allMask = n === 0 ? 0 : (1 << n) - 1;
  const neverLie = regulation.villagersNeverLie;

  const wolfSets: number[] = [];
  const termWolfSet: number[] = [];
  const termFree: number[] = [];
  const termFreeRoles: number[] = [];
  const termClaimRoles: number[] = [];

  const specials = SPECIALS.filter((r) => regulation.roles[r] === 1);
  const roles = new Uint8Array(C);

  forEachCombination(n, regulation.roles.werewolf, (w) => {
    if (w & attackedMask) return;
    if (premises.requireContinuing) {
      const wolvesAlive = popcount(w & aliveMask);
      if (wolvesAlive === 0 || wolvesAlive >= aliveCount - wolvesAlive) return;
    }
    const wIndex = wolfSets.length;
    let added = false;
    const free = allMask & ~w & ~claimMask;
    const freeSize = popcount(free);
    // W に入らない CO 者
    const inU: boolean[] = claimBit.map((b) => (w & b) === 0);
    for (let c = 0; c < C; c++) roles[c] = inU[c] ? CODE.villager : CODE.werewolf;

    const canHold = (c: number, r: Special): boolean => {
      if (!inU[c]) return false;
      if (r === 'seer') {
        const m = seerChecks[c]!;
        if ((w & m.black) !== m.black || (w & m.white) !== 0) return false;
      }
      if (r === 'medium') {
        const m = mediumChecks[c]!;
        if ((w & m.black) !== m.black || (w & m.white) !== 0) return false;
      }
      if (neverLie && r !== 'madman') {
        const set = claimSets[c]!;
        if (set.length !== 1 || set[0] !== r) return false;
      }
      return true;
    };

    const used = new Uint8Array(C);
    const place = (k: number, freeRoles: number, inFree: number): void => {
      if (k === specials.length) {
        if (inFree > freeSize) return;
        if (neverLie) for (let c = 0; c < C; c++) if (inU[c] && !used[c]) return; // 村人陣営の CO 者は騙らない
        if (!added) {
          wolfSets.push(w);
          added = true;
        }
        termWolfSet.push(wIndex);
        termFree.push(free);
        termFreeRoles.push(freeRoles);
        for (let c = 0; c < C; c++) termClaimRoles.push(roles[c]!);
        return;
      }
      const r = specials[k]!;
      // 潜伏（残りの人のだれか）
      place(k + 1, freeRoles | SPECIAL_BIT[r], inFree + 1);
      // CO 者のだれか
      for (let c = 0; c < C; c++) {
        if (used[c] || !canHold(c, r)) continue;
        used[c] = 1;
        roles[c] = CODE[r];
        place(k + 1, freeRoles, inFree);
        roles[c] = CODE.villager;
        used[c] = 0;
      }
    };
    place(0, 0, 0);
  });

  return {
    premises,
    regulation,
    players,
    index,
    claimants,
    claimSets,
    wolfSets: Int32Array.from(wolfSets),
    termCount: termWolfSet.length,
    termWolfSet: Int32Array.from(termWolfSet),
    termFree: Int32Array.from(termFree),
    termFreeRoles: Uint8Array.from(termFreeRoles),
    termClaimRoles: Uint8Array.from(termClaimRoles),
  };
}

/** n 個から k 個を並べる数 P(n, k)。 */
function permutations(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let p = 1;
  for (let i = 0; i < k; i++) p *= n - i;
  return p;
}

const ROLE_OF_CODE: readonly Role[] = ['villager', 'seer', 'medium', 'knight', 'madman', 'werewolf'];

/** 表を、ある人の知識と倍率で評価する。 */
export function evaluateTable(
  table: EnumerationTable,
  knowledge: Knowledge,
  options: InferenceOptions = {},
): InferenceResult {
  const { players, index, claimants } = table;
  const n = players.length;
  const C = claimants.length;
  const wolfSide = (options.multiplierScope ?? 'wolves') === 'wolfSide';
  const L = new Float64Array(n);
  for (const [i, p] of players.entries()) L[i] = options.logMultipliers?.[p] ?? 0;

  // 桁あふれを避けるため、最大になりうる対数の重みを引いておく
  const sorted = [...L].sort((a, b) => b - a);
  let shift = 0;
  for (let i = 0; i < table.regulation.roles.werewolf; i++) shift += Math.max(0, sorted[i] ?? 0);
  if (wolfSide && table.regulation.roles.madman)
    shift += Math.max(0, sorted[table.regulation.roles.werewolf] ?? 0);
  const eL = Float64Array.from(L, (x) => Math.exp(x));
  const eLwolfSide = wolfSide ? eL : new Float64Array(n).fill(1);

  // 知識
  const selfIndex = knowledge.self !== undefined ? index.get(knowledge.self) : undefined;
  const selfRole = selfIndex !== undefined ? knowledge.role : undefined;
  const selfBit = selfIndex !== undefined ? 1 << selfIndex : 0;
  const mates = selfRole === 'werewolf' ? maskOf(index, knowledge.wolfMates ?? []) : 0;
  const priv = privateChecks(knowledge);
  const pd = resultMasks(index, [...priv.divine, ...priv.medium]);
  const selfClaim = knowledge.self !== undefined ? claimants.indexOf(knowledge.self) : -1;

  const wolfWeight = new Float64Array(n);
  const madWeight = new Float64Array(n);
  const truthWeight = new Float64Array(C * 4);
  const wolfSetOk = new Int8Array(table.wolfSets.length).fill(-1);
  const wolfSetLog = new Float64Array(table.wolfSets.length);
  const wolfSetSum = new Float64Array(table.wolfSets.length);
  let count = 0;
  let sum = 0;

  for (let t = 0; t < table.termCount; t++) {
    const wi = table.termWolfSet[t]!;
    const w = table.wolfSets[wi]!;
    if (wolfSetOk[wi] === -1) {
      let ok = (w & pd.black) === pd.black && (w & pd.white) === 0;
      if (ok && selfRole !== undefined) {
        if (selfRole === 'werewolf') ok = (w & selfBit) !== 0 && (w & mates) === mates;
        else ok = (w & selfBit) === 0;
      }
      wolfSetOk[wi] = ok ? 1 : 0;
      let lw = -shift;
      for (let i = 0; i < n; i++) if (w & (1 << i)) lw += L[i]!;
      wolfSetLog[wi] = lw;
    }
    if (wolfSetOk[wi] === 0) continue;

    const base = t * C;
    // CO 者の中の自分
    if (
      selfClaim >= 0 &&
      selfRole !== undefined &&
      ROLE_OF_CODE[table.termClaimRoles[base + selfClaim]!] !== selfRole
    )
      continue;

    // 残りの人への配り方
    let free = table.termFree[t]!;
    let freeRoles = table.termFreeRoles[t]!;
    let fixedMad = -1;
    if (selfRole !== undefined && (free & selfBit) !== 0) {
      if (selfRole === 'villager') {
        free &= ~selfBit;
      } else if (selfRole !== 'werewolf' && freeRoles & SPECIAL_BIT[selfRole]) {
        freeRoles &= ~SPECIAL_BIT[selfRole];
        free &= ~selfBit;
        if (selfRole === 'madman') fixedMad = selfIndex!;
      } else continue;
    }
    const m = popcount(free);
    const k = popcount(freeRoles);
    const ways = permutations(m, k);
    if (ways === 0) continue;

    // 重み（W の倍率 × CO 者・潜伏の狂人の倍率 × 配り方の数）
    let factor = Math.exp(wolfSetLog[wi]!);
    let claimMad = -1;
    for (let c = 0; c < C; c++)
      if (table.termClaimRoles[base + c] === CODE.madman) claimMad = index.get(claimants[c]!)!;
    let weight: number;
    if (claimMad >= 0) {
      factor *= eLwolfSide[claimMad]!;
      weight = factor * ways;
      madWeight[claimMad] = madWeight[claimMad]! + weight;
    } else if (fixedMad >= 0) {
      factor *= eLwolfSide[fixedMad]!;
      weight = factor * ways;
      madWeight[fixedMad] = madWeight[fixedMad]! + weight;
    } else if (freeRoles & SPECIAL_BIT.madman) {
      const each = permutations(m - 1, k - 1);
      weight = 0;
      for (let i = 0; i < n; i++)
        if (free & (1 << i)) {
          const wx = factor * eLwolfSide[i]! * each;
          madWeight[i] = madWeight[i]! + wx;
          weight += wx;
        }
    } else {
      weight = factor * ways;
    }

    count += ways;
    sum += weight;
    wolfSetSum[wi] = wolfSetSum[wi]! + weight;
    for (let c = 0; c < C; c++) {
      const code = table.termClaimRoles[base + c]!;
      if (code >= CODE.seer && code <= CODE.knight)
        truthWeight[c * 4 + code] = truthWeight[c * 4 + code]! + weight;
    }
  }

  for (let wi = 0; wi < table.wolfSets.length; wi++) {
    const s = wolfSetSum[wi]!;
    if (s === 0) continue;
    const w = table.wolfSets[wi]!;
    for (let i = 0; i < n; i++) if (w & (1 << i)) wolfWeight[i] = wolfWeight[i]! + s;
  }

  const wolf: Record<PlayerId, number> = {};
  const madman: Record<PlayerId, number> = {};
  for (const [i, p] of players.entries()) {
    wolf[p] = sum > 0 ? wolfWeight[i]! / sum : 0;
    madman[p] = sum > 0 ? madWeight[i]! / sum : 0;
  }
  const claimTruth = emptyClaimTruth(table.premises);
  for (const [c, p] of claimants.entries())
    for (const r of table.claimSets[c]!) claimTruth[r][p] = sum > 0 ? truthWeight[c * 4 + CODE[r]]! / sum : 0;

  return { count, logWeight: sum > 0 ? Math.log(sum) + shift : -Infinity, wolf, madman, claimTruth };
}

/** 盤面から推理する（設計 6.1・6.2）。結果はオラクル（oracleInfer）と同じ形。 */
export function infer(
  board: Board,
  knowledge: Knowledge,
  regulation: Regulation,
  options: InferenceOptions = {},
): InferenceResult {
  return evaluateTable(buildTable(premisesOf(board), regulation), knowledge, options);
}
