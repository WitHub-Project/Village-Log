import type { Board } from '../board';
import type { FeatureId } from '../content';
import type { PlayerId } from '../types';
import { finalVotes, lineBetween, pairWeights, type LineWeights } from './lines';

/**
 * 推理の特徴 f_jk を盤面から数える（仕様 5.4 の7項目＋確黒とのライン。INF-05）。
 * 数えた結果は根拠として、倍率への影響が最も大きいものを1行で表示する。
 */
export interface Evidence {
  readonly feature: FeatureId;
  /** 特徴の回数（ラインは辺の重み）。 */
  readonly count: number;
  /** 関わる人（庇った黒の人、そろった確黒など）。 */
  readonly related?: PlayerId;
}

export interface FeatureContext {
  /** 人狼が確定した人（重みなしの推理で人狼度が1）。 */
  readonly confirmedBlack: ReadonlySet<PlayerId>;
  readonly lineWeights: LineWeights;
  /** 発言が少ない人とみなす割合（生存者の下位20%）。 */
  readonly quietFraction?: number;
}

const firstDay = (days: Iterable<number>): number => Math.min(Infinity, ...days);

/** 各人の特徴。特徴のない人は空の配列。 */
export function countFeatures(board: Board, ctx: FeatureContext): Record<PlayerId, Evidence[]> {
  const out: Record<PlayerId, Evidence[]> = {};
  for (const p of board.players) out[p] = [];
  const push = (p: PlayerId, e: Evidence) => {
    if (e.count > 0) out[p]!.push(e);
  };

  // 黒判定を受けた人と、その最初の日
  const blackSince = new Map<PlayerId, number>();
  for (const r of board.results)
    if (r.kind === 'divine' && r.result === 'black')
      blackSince.set(r.target, Math.min(blackSince.get(r.target) ?? Infinity, r.day));

  // 1. 黒判定を受けた人を庇った
  for (const p of board.players) {
    const defended = board.relations.filter(
      (r) => r.from === p && r.type === 'defend' && r.to !== p && r.day >= (blackSince.get(r.to) ?? Infinity),
    );
    if (defended.length)
      push(p, { feature: 'defendedBlack', count: defended.length, related: defended.at(-1)!.to });
  }

  // 2. 投票先を直前で変えた（宣言と実際の投票が違う日の数）
  const votes = finalVotes(board);
  const declared = new Map<string, PlayerId>();
  for (const d of board.declarations) declared.set(`${d.day}\u0000${d.by}`, d.target);
  for (const p of board.players) {
    let n = 0;
    for (const [day, byVoter] of votes) {
      const said = declared.get(`${day}\u0000${p}`);
      const did = byVoter.get(p);
      if (said !== undefined && did !== undefined && said !== did) n++;
    }
    push(p, { feature: 'lateVoteChange', count: n });
  }

  // 3. 発言や言及が極端に少ない（生存者の下位20%）
  const alive = board.players.filter((p) => board.status[p]?.alive !== false);
  const activity = (p: PlayerId) => (board.stats[p]?.talks ?? 0) + (board.stats[p]?.mentions ?? 0);
  const sorted = alive.map(activity).sort((a, b) => a - b);
  if (sorted.length >= 3 && sorted.at(-1)! > 0) {
    const k = Math.max(1, Math.floor(sorted.length * (ctx.quietFraction ?? 0.2)));
    const threshold = sorted[k - 1]!;
    if (threshold < sorted.at(-1)!)
      for (const p of alive) if (activity(p) <= threshold) push(p, { feature: 'quiet', count: 1 });
  }

  // 4. 理由のない意見の変更（C-08）
  for (const p of board.players)
    push(p, { feature: 'unexplainedFlip', count: board.stats[p]?.opinionChanges ?? 0 });

  // 5. 同調だけで自分の意見がない
  for (const p of board.players) {
    const mine = board.relations.filter((r) => r.from === p);
    const agrees = mine.filter((r) => r.type === 'agree').length;
    const own = mine.filter((r) => r.type === 'suspect' || r.type === 'defend' || r.type === 'object').length;
    if (agrees >= 2 && own === 0) push(p, { feature: 'followerOnly', count: 1 });
  }

  // 6・7・8. 確黒との関係
  const lines = pairWeights(board, ctx.lineWeights);
  const revealDay = new Map<PlayerId, number>();
  for (const b of ctx.confirmedBlack) {
    const day = firstDay(
      board.results.filter((r) => r.target === b && r.result === 'black').map((r) => r.day),
    );
    revealDay.set(b, day === Infinity ? board.day : day);
  }
  for (const p of board.players) {
    if (ctx.confirmedBlack.has(p)) continue;
    let bestSame: Evidence | undefined;
    let early = 0;
    let earlyWho: PlayerId | undefined;
    let bestLine: Evidence | undefined;
    for (const b of ctx.confirmedBlack) {
      let same = 0;
      for (const byVoter of votes.values()) {
        const mine = byVoter.get(p);
        if (mine !== undefined && mine === byVoter.get(b)) same++;
      }
      if (same >= 2 && same > (bestSame?.count ?? 0))
        bestSame = { feature: 'votedWithBlack', count: same, related: b };
      if (
        board.relations.some(
          (r) => r.from === p && r.to === b && r.type === 'suspect' && r.day < revealDay.get(b)!,
        )
      ) {
        early++;
        earlyWho ??= b;
      }
      const w = lineBetween(lines, p, b);
      if (w > 0 && w > (bestLine?.count ?? 0)) bestLine = { feature: 'lineWithBlack', count: w, related: b };
    }
    if (bestSame) push(p, bestSame);
    if (early)
      push(p, {
        feature: 'earlySuspectedBlack',
        count: early,
        ...(earlyWho !== undefined ? { related: earlyWho } : {}),
      });
    if (bestLine) push(p, bestLine);
  }
  return out;
}

/** 特徴から対数倍率 L_j = Σ f_jk log r_k を作る。 */
export function logMultipliersOf(
  evidence: Readonly<Record<PlayerId, readonly Evidence[]>>,
  multipliers: Readonly<Record<FeatureId, { readonly multiplier: number }>>,
): Record<PlayerId, number> {
  const out: Record<PlayerId, number> = {};
  for (const [p, list] of Object.entries(evidence) as [PlayerId, readonly Evidence[]][])
    out[p] = list.reduce((s, e) => s + e.count * Math.log(multipliers[e.feature].multiplier), 0);
  return out;
}

/** 倍率への影響が最も大きい根拠（影響がなければ undefined）。 */
export function strongestEvidence(
  list: readonly Evidence[],
  multipliers: Readonly<Record<FeatureId, { readonly multiplier: number }>>,
): Evidence | undefined {
  let best: Evidence | undefined;
  let bestImpact = 0;
  for (const e of list) {
    const impact = Math.abs(e.count * Math.log(multipliers[e.feature].multiplier));
    if (impact > bestImpact) {
      best = e;
      bestImpact = impact;
    }
  }
  return best;
}
