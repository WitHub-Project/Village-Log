import type { Board } from '../board';
import { invariant } from '../shared/assert';
import {
  isClaimable,
  CLAIMABLE_ROLES,
  ROLES,
  teamOf,
  type ClaimableRole,
  type Knowledge,
  type PlayerId,
  type Regulation,
  type Role,
} from '../types';
import { emptyClaimTruth, premisesOf, privateChecks, type Premises, type Result } from './premises';
import { hiddenLogWeights, type InferenceOptions, type InferenceResult } from './types';

/** オラクルが扱う最大の人数（全列挙なので小さな村だけ。テストの正解に使う）。 */
export const ORACLE_MAX_PLAYERS = 9;

/**
 * 内訳を一つずつ全部作り、確定情報と矛盾するものを捨てて人狼度を出す（仕様 5.4。INF-01）。
 *
 * 捨てる条件:
 * 1. 自分の役職と私的情報（仲間・自分の占い・霊能の結果）に合わない
 * 2. 本物の占い師・霊能者の結果が正しくない
 * 3. 襲撃された人が人狼
 * 4. ゲームが続いていない（生存する人狼が0、または人間以上）。終わった盤面では使わない
 * 5. 村人陣営が役職を騙っている（villagersNeverLie が真のとき）
 */
export function oracleInfer(
  board: Board,
  knowledge: Knowledge,
  regulation: Regulation,
  options: InferenceOptions = {},
): InferenceResult {
  const premises = premisesOf(board);
  const n = premises.players.length;
  invariant(n <= ORACLE_MAX_PLAYERS, `オラクルは${ORACLE_MAX_PLAYERS}人まで（${n}人）`);
  const total = ROLES.reduce((s, r) => s + regulation.roles[r], 0);
  invariant(total === n, `役職の合計（${total}）と人数（${n}）が違う`);

  const scope = options.multiplierScope ?? 'wolves';
  const L = options.logMultipliers ?? {};
  const hidden = hiddenLogWeights(options);
  const priv = privateChecks(knowledge);

  const wolfW = new Map<PlayerId, number>();
  const madW = new Map<PlayerId, number>();
  const truthW = new Map<string, number>();
  let count = 0;
  const weights: number[] = [];
  const assignments: Role[][] = [];

  const remaining: Record<Role, number> = { ...regulation.roles };
  const current: Role[] = [];
  const recurse = (i: number): void => {
    if (i === n) {
      if (consistent(current, premises, knowledge, priv, regulation)) assignments.push([...current]);
      return;
    }
    for (const r of ROLES) {
      if (remaining[r] === 0) continue;
      remaining[r]--;
      current.push(r);
      recurse(i + 1);
      current.pop();
      remaining[r]++;
    }
  };
  recurse(0);

  // 対数の重み（倍率は範囲に入る役職の人にだけ掛かる）
  const logWeights = assignments.map((a) =>
    a.reduce((s, role, j) => {
      const p = premises.players[j]!;
      const inScope = scope === 'wolves' ? role === 'werewolf' : teamOf(role) === 'wolf';
      let x = inScope ? s + (L[p] ?? 0) : s;
      if (isClaimable(role) && !premises.claimants[role].includes(p)) x += hidden[role];
      return x;
    }, 0),
  );
  const max = logWeights.length ? Math.max(...logWeights) : 0;
  for (const [k, a] of assignments.entries()) {
    const w = Math.exp(logWeights[k]! - max);
    weights.push(w);
    count++;
    for (const [j, role] of a.entries()) {
      const p = premises.players[j]!;
      if (role === 'werewolf') wolfW.set(p, (wolfW.get(p) ?? 0) + w);
      if (role === 'madman') madW.set(p, (madW.get(p) ?? 0) + w);
      for (const r of CLAIMABLE_ROLES)
        if (role === r && premises.claimants[r].includes(p))
          truthW.set(`${r}:${p}`, (truthW.get(`${r}:${p}`) ?? 0) + w);
    }
  }
  const sum = weights.reduce((s, w) => s + w, 0);
  const wolf: Record<PlayerId, number> = {};
  const madman: Record<PlayerId, number> = {};
  for (const p of premises.players) {
    wolf[p] = sum > 0 ? (wolfW.get(p) ?? 0) / sum : 0;
    madman[p] = sum > 0 ? (madW.get(p) ?? 0) / sum : 0;
  }
  const claimTruth = emptyClaimTruth(premises);
  for (const r of CLAIMABLE_ROLES)
    for (const p of premises.claimants[r])
      claimTruth[r][p] = sum > 0 ? (truthW.get(`${r}:${p}`) ?? 0) / sum : 0;

  return { count, logWeight: count > 0 ? Math.log(sum) + max : -Infinity, wolf, madman, claimTruth };
}

function resultsHold(
  results: readonly Result[] | undefined,
  a: readonly Role[],
  index: Map<PlayerId, number>,
) {
  for (const r of results ?? []) {
    const j = index.get(r.target);
    if (j === undefined) continue;
    if ((a[j] === 'werewolf') !== (r.result === 'black')) return false;
  }
  return true;
}

function consistent(
  a: readonly Role[],
  premises: Premises,
  knowledge: Knowledge,
  priv: { divine: Result[]; medium: Result[] },
  regulation: Regulation,
): boolean {
  const index = new Map(premises.players.map((p, j) => [p, j]));
  // 1. 自分の役職と私的情報
  if (knowledge.self !== undefined && knowledge.role !== undefined) {
    const j = index.get(knowledge.self);
    if (j !== undefined && a[j] !== knowledge.role) return false;
    if (knowledge.role === 'werewolf')
      for (const m of knowledge.wolfMates ?? []) {
        const k = index.get(m);
        if (k !== undefined && a[k] !== 'werewolf') return false;
      }
  }
  if (!resultsHold(priv.divine, a, index) || !resultsHold(priv.medium, a, index)) return false;
  // 2. 本物の占い師・霊能者の結果は正しい
  for (const [j, p] of premises.players.entries()) {
    if (a[j] === 'seer' && !resultsHold(premises.divineResults.get(p), a, index)) return false;
    if (a[j] === 'medium' && !resultsHold(premises.mediumResults.get(p), a, index)) return false;
  }
  // 3. 襲撃された人は人狼でない
  for (const p of premises.attacked) if (a[index.get(p)!] === 'werewolf') return false;
  // 4. ゲームが続いている
  if (premises.requireContinuing) {
    let wolves = 0;
    let humans = 0;
    for (const [j, p] of premises.players.entries())
      if (premises.alive.has(p)) {
        if (a[j] === 'werewolf') wolves++;
        else humans++;
      }
    if (wolves === 0 || wolves >= humans) return false;
  }
  // 5. 村人陣営は騙らない
  if (regulation.villagersNeverLie)
    for (const r of CLAIMABLE_ROLES as readonly ClaimableRole[])
      for (const p of premises.claimants[r]) {
        const role = a[index.get(p)!]!;
        if (teamOf(role) === 'village' && role !== r) return false;
      }
  return true;
}
