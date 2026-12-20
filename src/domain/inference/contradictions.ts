import { activeCos, alivePlayers, type Board } from '../board';
import { finalVotes as finalVotesOf } from './lines';
import type { ContradictionId, ContradictionRule, FindingSeverity } from '../content';
import { isFinalDay } from '../rules/victory';
import {
  CLAIMABLE_ROLES,
  isWolf,
  ROLE_LABELS,
  type ClaimableRole,
  type Knowledge,
  type PlayerId,
  type Regulation,
} from '../types';
import type { InferenceResult } from './types';

/**
 * 矛盾検知 C-01〜C-10（仕様 5.3、設計 6.5。INF-08）。ルールごとに (盤面, レギュレーション, 設定) から Finding を返す。
 * 「確定」の矛盾は、重みなしの推理で本物である内訳が残らない CO 者からも導く。
 */
export interface Finding {
  readonly id: ContradictionId;
  readonly severity: FindingSeverity;
  /** 関わる人（画面で強調する）。 */
  readonly players: readonly PlayerId[];
  /** 表示文の差し込み（A・B は人、role は役職、count は数、before・after は意見）。 */
  readonly params: FindingParams;
}

export interface FindingParams {
  readonly A?: PlayerId;
  readonly B?: PlayerId;
  readonly role?: ClaimableRole;
  readonly count?: number;
  readonly before?: 'positive' | 'negative';
  readonly after?: 'positive' | 'negative';
}

export type ContradictionConfig = Readonly<Record<ContradictionId, ContradictionRule>>;

export interface DetectInput {
  readonly board: Board;
  readonly regulation: Regulation;
  readonly config: ContradictionConfig;
  /** 自分の知識（C-05）。 */
  readonly knowledge?: Knowledge;
  /** 重みなしの推理の結果（内訳からの「確定」と C-10 の人狼の数）。 */
  readonly inference?: InferenceResult;
}

type Rule = (input: DetectInput) => Omit<Finding, 'severity'>[];

const RULES: Readonly<Record<ContradictionId, Rule>> = {
  // 同じ役職の CO が、設定上の役職数より多い
  'C-01': ({ board, regulation }) =>
    CLAIMABLE_ROLES.flatMap((role) => {
      const cos = activeCos(board, role).map((c) => c.by);
      return cos.length > regulation.roles[role]
        ? [{ id: 'C-01' as const, players: cos, params: { role, count: cos.length } }]
        : [];
    }),

  // 人狼陣営（人狼＋狂人）より多い人が騙っていることになる
  'C-02': ({ board, regulation, inference }) => {
    const liars = CLAIMABLE_ROLES.reduce(
      (s, role) => s + Math.max(0, activeCos(board, role).length - regulation.roles[role]),
      0,
    );
    const cap = regulation.roles.werewolf + regulation.roles.madman;
    const players = activeCos(board).map((c) => c.by);
    if (liars > cap || inference?.count === 0) return [{ id: 'C-02', players, params: { count: liars } }];
    return [];
  },

  // 同じ占い師が、同じ人に日によって白と黒を出した
  'C-03': ({ board }) => {
    const out: Omit<Finding, 'severity'>[] = [];
    const seen = new Set<string>();
    for (const r of board.results) {
      if (r.kind !== 'divine') continue;
      const opposite = board.results.find(
        (s) => s.kind === 'divine' && s.by === r.by && s.target === r.target && s.result !== r.result,
      );
      const key = `${r.by}\u0000${r.target}`;
      if (opposite && !seen.has(key)) {
        seen.add(key);
        out.push({ id: 'C-03', players: [r.by, r.target], params: { A: r.target, B: r.by } });
      }
    }
    return out;
  },

  // 襲撃された人に黒を出していた占い師は偽物
  'C-04': ({ board }) => {
    const attacked = new Set(board.deaths.filter((d) => d.cause === 'attack').map((d) => d.target));
    const out: Omit<Finding, 'severity'>[] = [];
    for (const r of board.results)
      if (r.kind === 'divine' && r.result === 'black' && attacked.has(r.target))
        out.push({ id: 'C-04', players: [r.by, r.target], params: { A: r.target, B: r.by } });
    return dedupe(out);
  },

  // 自分だけが知る情報と決定的に合わない
  'C-05': ({ board, knowledge }) => {
    if (!knowledge?.self || !knowledge.role) return [];
    const self = knowledge.self;
    const role = knowledge.role;
    const out: Omit<Finding, 'severity'>[] = [];
    // 自分の役職を名乗る他の人は偽物
    if (role === 'seer' || role === 'medium' || role === 'knight')
      for (const c of activeCos(board, role))
        if (c.by !== self) out.push({ id: 'C-05', players: [c.by], params: { A: c.by, role } });
    // 人狼かどうかを知っている人への占い結果
    const knownWolves = role === 'werewolf' ? new Set([self, ...(knowledge.wolfMates ?? [])]) : undefined;
    for (const r of board.results) {
      if (r.kind !== 'divine' || r.by === self) continue;
      const wrongOnSelf = !isWolf(role) && r.target === self && r.result === 'black';
      const wrongForWolf =
        knownWolves && (knownWolves.has(r.target) ? r.result === 'white' : r.result === 'black');
      if (wrongOnSelf || wrongForWolf)
        out.push({ id: 'C-05', players: [r.by], params: { A: r.by, role: 'seer' } });
    }
    return dedupe(out);
  },

  // 占いで白を出した相手を、同じ占い師が疑っている
  'C-06': ({ board }) => {
    const out: Omit<Finding, 'severity'>[] = [];
    for (const r of board.results)
      if (r.kind === 'divine' && r.result === 'white')
        if (
          board.relations.some(
            (x) => x.from === r.by && x.to === r.target && x.type === 'suspect' && x.day >= r.day,
          )
        )
          out.push({ id: 'C-06', players: [r.by, r.target], params: { A: r.target, B: r.by } });
    return dedupe(out);
  },

  // 投票先の宣言と実際の投票が違う
  'C-07': ({ board }) => {
    const out: Omit<Finding, 'severity'>[] = [];
    const declared = new Map<string, PlayerId>();
    for (const d of board.declarations) declared.set(`${d.day}\u0000${d.by}`, d.target);
    for (const [day, byVoter] of finalVotesOf(board))
      for (const [voter, target] of byVoter) {
        const said = declared.get(`${day}\u0000${voter}`);
        if (said !== undefined && said !== target)
          out.push({ id: 'C-07', players: [voter], params: { A: voter, B: target } });
      }
    return out;
  },

  // 前の発言と反対の主張をした（理由の有無は分類できるようになったら絞る）
  'C-08': ({ board }) =>
    board.opinionChanges.map((c) => ({
      id: 'C-08' as const,
      players: [c.from, c.to],
      params: { A: c.from, B: c.to, before: c.before, after: c.after },
    })),

  // 霊能結果が、処刑された人への占い結果と食い違う
  'C-09': ({ board }) => {
    const out: Omit<Finding, 'severity'>[] = [];
    for (const m of board.results) {
      if (m.kind !== 'medium') continue;
      for (const d of board.results)
        if (d.kind === 'divine' && d.target === m.target && d.result !== m.result)
          out.push({ id: 'C-09', players: [m.by, d.by, m.target], params: { A: m.target, B: d.by } });
    }
    return dedupe(out);
  },

  // 生存者の数から、今日の処刑を間違えると負ける
  'C-10': ({ board, regulation, inference }) => {
    const alive = alivePlayers(board);
    const deadWolves = board.players.filter(
      (p) =>
        board.status[p]?.alive === false &&
        inference !== undefined &&
        inference.count > 0 &&
        (inference.wolf[p] ?? 0) >= 1 - 1e-9,
    ).length;
    const wolvesAlive = Math.max(1, regulation.roles.werewolf - deadWolves);
    return isFinalDay(alive.length, wolvesAlive)
      ? [{ id: 'C-10', players: [], params: { count: alive.length } }]
      : [];
  },
};

function dedupe(list: Omit<Finding, 'severity'>[]): Omit<Finding, 'severity'>[] {
  const seen = new Set<string>();
  return list.filter((f) => {
    const key = `${f.id}|${f.players.join(',')}|${JSON.stringify(f.params)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** そのレギュレーションでルールが有効か。 */
export function isRuleEnabled(
  config: ContradictionConfig,
  id: ContradictionId,
  regulation: Regulation,
): boolean {
  const rule = config[id];
  return rule.enabled && !rule.disabledFor.includes(regulation.id);
}

/** 内訳から導く「確定」: 本物である内訳が残らない CO 者（他のルールで偽物と分かった人を除く）。 */
function derivedFakes(input: DetectInput, already: ReadonlySet<PlayerId>): Omit<Finding, 'severity'>[] {
  const inf = input.inference;
  if (!inf || inf.count === 0) return [];
  const out: Omit<Finding, 'severity'>[] = [];
  for (const role of CLAIMABLE_ROLES)
    for (const c of activeCos(input.board, role))
      if ((inf.claimTruth[role][c.by] ?? 1) <= 1e-12 && !already.has(c.by))
        out.push({ id: 'C-05', players: [c.by], params: { A: c.by, role } });
  return out;
}

/** 有効なルールをすべて当てる。確定を先に、ルールの番号順に並べる。 */
export function detectContradictions(input: DetectInput): Finding[] {
  const out: Finding[] = [];
  for (const id of Object.keys(RULES) as ContradictionId[]) {
    if (!isRuleEnabled(input.config, id, input.regulation)) continue;
    for (const f of RULES[id](input)) out.push({ ...f, severity: input.config[id].severity });
  }
  if (isRuleEnabled(input.config, 'C-05', input.regulation)) {
    const fakes = new Set(
      out
        .filter((f) => f.severity === 'definite' && (f.id === 'C-04' || f.id === 'C-05'))
        .map((f) => f.params.B ?? f.params.A!),
    );
    for (const f of derivedFakes(input, fakes)) out.push({ ...f, severity: 'definite' });
  }
  return out.sort((a, b) =>
    a.severity === b.severity ? a.id.localeCompare(b.id) : a.severity === 'definite' ? -1 : 1,
  );
}

const STANCE_LABEL = { positive: '白い', negative: '怪しい' } as const;

/** 表示文を作る（{A}{B} は名前、{役職}・{数}・{前}・{後}）。 */
export function formatFinding(f: Finding, template: string, nameOf: (p: PlayerId) => string): string {
  return template
    .replaceAll('{A}', f.params.A !== undefined ? nameOf(f.params.A) : '')
    .replaceAll('{B}', f.params.B !== undefined ? nameOf(f.params.B) : '')
    .replaceAll('{役職}', f.params.role ? ROLE_LABELS[f.params.role] : '')
    .replaceAll('{数}', f.params.count !== undefined ? String(f.params.count) : '')
    .replaceAll('{前}', f.params.before ? STANCE_LABEL[f.params.before] : '')
    .replaceAll('{後}', f.params.after ? STANCE_LABEL[f.params.after] : '');
}
