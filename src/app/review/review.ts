import { buildBoard } from '@domain/board/board';
import type { FactLog } from '@domain/board/log';
import type { RulesContent } from '@domain/content';
import type { Assessment, WeighedInference } from '@domain/inference/weights';
import { weighInference } from '@domain/inference/weights';
import { teamOf, type Knowledge, type PlayerId, type Regulation, type Role, type Team } from '@domain/types';

/**
 * app/review（APP-03。仕様 6.7、F-13 の Phase 1 の範囲）。ゲームの後に、全員の役職、日ごとの人狼度の推移
 * （あなたの見立てと、公開後の CPU の見立て）、あなたの投票が人狼に当たったか、当たり・外れの要因（推理の根拠）を出す。
 * 定型文での「勝負どころ」は ADV-08（GAP-17）。
 */
export interface ReviewInput {
  readonly players: readonly PlayerId[];
  readonly names: Readonly<Record<PlayerId, string>>;
  readonly roles: Readonly<Record<PlayerId, Role>>;
  readonly you: PlayerId;
  readonly log: FactLog;
  readonly regulation: Regulation;
  /** 各プレイヤーの知識（ゲームの後に公開。あなたを含む）。 */
  readonly knowledge: Readonly<Record<PlayerId, Knowledge>>;
  readonly rules: Pick<RulesContent, 'features' | 'hiddenRoleWeights' | 'lineWeights' | 'displayStep'>;
  readonly winner?: 'village' | 'wolf';
}

export interface ReviewPlayer {
  readonly player: PlayerId;
  readonly name: string;
  readonly role: Role;
  readonly team: Team;
  readonly alive: boolean;
  readonly you: boolean;
}

export interface ReviewDay {
  readonly day: number;
  /** あなたの見立て（表示用の人狼度）。 */
  readonly yours: Readonly<Record<PlayerId, number>>;
  /** 村人陣営の CPU の見立ての平均（公開後）。 */
  readonly cpu: Readonly<Record<PlayerId, number>>;
}

export interface ReviewVote {
  readonly day: number;
  readonly runoff: boolean;
  readonly target: PlayerId;
  readonly targetRole: Role;
  /** 人狼に当たったか。 */
  readonly hit: boolean;
  /** その日のあなたの見立てでの、投票先の人狼度と根拠。 */
  readonly wolf: number;
  readonly reasons: readonly string[];
}

export interface ReviewWolf {
  readonly player: PlayerId;
  /** 最後の日のあなたの見立て。 */
  readonly wolf: number;
  /** あなたの見立てで何番目に疑わしかったか（あなたを除く。1から）。 */
  readonly rank: number;
  readonly reasons: readonly string[];
}

export interface Review {
  readonly players: readonly ReviewPlayer[];
  readonly days: readonly ReviewDay[];
  readonly votes: readonly ReviewVote[];
  /** 投票が人狼に当たった割合（投票がなければ undefined）。 */
  readonly hitRate?: number;
  readonly wolves: readonly ReviewWolf[];
  /** あなたの陣営が勝ったか。 */
  readonly won?: boolean;
}

const dayOf = (fact: FactLog[number]['fact']) => ('day' in fact ? fact.day : 0);

/** その日の終わりまでの事実と知識。 */
function upTo(input: ReviewInput, day: number) {
  const log = input.log.filter((e) => dayOf(e.fact) <= day);
  return { board: buildBoard(input.players, log), log };
}

function knowledgeUpTo(k: Knowledge, day: number): Knowledge {
  return { ...k, privateResults: k.privateResults.filter((r) => r.day <= day) };
}

function infer(input: ReviewInput, day: number, who: PlayerId): WeighedInference {
  const { board } = upTo(input, day);
  return weighInference(board, knowledgeUpTo(input.knowledge[who]!, day), input.regulation, {
    features: input.rules.features,
    hiddenRoleWeights: input.rules.hiddenRoleWeights,
    lineWeights: input.rules.lineWeights,
    displayStep: input.rules.displayStep,
  });
}

/** 推理の根拠を、配信データの定型（rules.features の reason）で言う。 */
export function reasonsOf(a: Assessment | undefined, input: ReviewInput): string[] {
  if (!a) return [];
  if (a.status === 'confirmedBlack') return ['結果から人狼と確定していた'];
  if (a.status === 'confirmedWhite') return ['結果から人間と確定していた'];
  const strength = (e: Assessment['evidence'][number]) =>
    Math.abs(Math.log(input.rules.features[e.feature]?.multiplier ?? 1)) * e.count;
  return [...a.evidence]
    .sort((x, y) => strength(y) - strength(x))
    .slice(0, 2)
    .map((e) => {
      const template = input.rules.features[e.feature]?.reason ?? e.feature;
      return e.related === undefined
        ? template
        : template.split('{A}').join(input.names[e.related] ?? e.related);
    });
}

export function buildReview(input: ReviewInput): Review {
  const lastDay = Math.max(1, ...input.log.map((e) => dayOf(e.fact)));
  const finalBoard = buildBoard(input.players, input.log);
  const players = input.players.map((p): ReviewPlayer => ({
    player: p,
    name: input.names[p] ?? p,
    role: input.roles[p]!,
    team: teamOf(input.roles[p]!),
    alive: finalBoard.status[p]?.alive !== false,
    you: p === input.you,
  }));
  const villageCpus = input.players.filter(
    (p) => p !== input.you && teamOf(input.roles[p]!) === 'village' && input.roles[p] !== 'madman',
  );

  const views = new Map<number, WeighedInference>();
  const days: ReviewDay[] = [];
  for (let day = 1; day <= lastDay; day++) {
    const mine = infer(input, day, input.you);
    views.set(day, mine);
    const sums: Record<PlayerId, number> = {};
    for (const cpu of villageCpus) {
      const w = infer(input, day, cpu);
      for (const p of input.players) sums[p] = (sums[p] ?? 0) + (w.players[p]?.display ?? 0);
    }
    days.push({
      day,
      yours: Object.fromEntries(input.players.map((p) => [p, mine.players[p]?.display ?? 0])),
      cpu: Object.fromEntries(
        input.players.map((p) => [
          p,
          villageCpus.length ? Math.round((sums[p]! / villageCpus.length) * 1000) / 1000 : 0,
        ]),
      ),
    });
  }

  // あなたの最終の投票（同じ日・同じ決選では最後の票）
  const final = new Map<string, { day: number; runoff: boolean; target: PlayerId }>();
  for (const v of finalBoard.votes)
    if (v.by === input.you)
      final.set(`${v.day}:${v.runoff}`, { day: v.day, runoff: v.runoff, target: v.target });
  const votes = [...final.values()]
    .sort((a, b) => a.day - b.day || Number(a.runoff) - Number(b.runoff))
    .map((v): ReviewVote => {
      const view = views.get(v.day);
      const a = view?.players[v.target];
      return {
        ...v,
        targetRole: input.roles[v.target]!,
        hit: input.roles[v.target] === 'werewolf',
        wolf: a?.display ?? 0,
        reasons: reasonsOf(a, input),
      };
    });

  const last = views.get(lastDay)!;
  const order = input.players
    .filter((p) => p !== input.you)
    .sort((a, b) => (last.players[b]?.wolf ?? 0) - (last.players[a]?.wolf ?? 0));
  const wolves = input.players
    .filter((p) => input.roles[p] === 'werewolf' && p !== input.you)
    .map((p): ReviewWolf => ({
      player: p,
      wolf: last.players[p]?.display ?? 0,
      rank: order.indexOf(p) + 1,
      reasons: reasonsOf(last.players[p], input),
    }));

  const yourRole = input.roles[input.you];
  return {
    players,
    days,
    votes,
    ...(votes.length ? { hitRate: votes.filter((v) => v.hit).length / votes.length } : {}),
    wolves,
    ...(input.winner && yourRole ? { won: input.winner === teamOf(yourRole) } : {}),
  };
}

export interface WolfRankDay {
  readonly day: number;
  /** その日の人狼度の上位（人狼の数だけ。あなたを除く）。 */
  readonly top: readonly PlayerId[];
  /** 上位に入った実際の人狼の数。 */
  readonly hits: number;
  readonly wolves: number;
}

/**
 * 人狼度の当たり方（REAL-12。仕様 11.1）: 各日の人狼度の上位（人狼の数だけ）に、実際の人狼が何人入ったか。
 * 同じ値なら席順。あなた（exclude。記録係なら無し）は除く。
 */
export function wolfRanking(
  review: Review,
  exclude?: PlayerId,
): {
  readonly days: readonly WolfRankDay[];
  readonly rate?: number;
} {
  const wolves = review.players.filter((p) => p.role === 'werewolf');
  const wolfIds = new Set(wolves.map((p) => p.player));
  const candidates = review.players.filter((p) => p.player !== exclude).map((p) => p.player);
  const days = review.days.map((d): WolfRankDay => {
    const k = Math.min(wolves.filter((w) => w.player !== exclude).length, candidates.length);
    const top = [...candidates]
      .map((p, i) => ({ p, i, w: d.yours[p] ?? 0 }))
      .sort((a, b) => b.w - a.w || a.i - b.i)
      .slice(0, k)
      .map((x) => x.p);
    return { day: d.day, top, hits: top.filter((p) => wolfIds.has(p)).length, wolves: k };
  });
  const total = days.reduce((n, d) => n + d.wolves, 0);
  const hit = days.reduce((n, d) => n + d.hits, 0);
  return { days, ...(total > 0 ? { rate: hit / total } : {}) };
}
