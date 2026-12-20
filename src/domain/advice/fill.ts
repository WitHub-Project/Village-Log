import { alivePlayers, declarationsOn, type Board } from '../board/board';
import type { Advice } from '../content';
import { DEFAULT_LINE_WEIGHTS, topLines } from '../inference/lines';
import { remainingExecutions } from '../rules/victory';
import type { ClaimableRole, Color, PlayerId } from '../types';
import { claimants, leadingTargets, mates, myClaim, myWhites, others } from './situations/helpers';
import type { AdviceInput } from './situations/types';
import { visibleWolvesAlive } from './stage';

/**
 * 差し込み欄の解決と「使わない条件」（ADV-06。設計 7.2、仕様 5.6、付録B.1）。
 * 差し込み欄は盤面・推理・あなたの知識から埋める。文を作らず、名前・人数・色・名前の並びだけを入れる。
 * 埋められなければ差し込みなしの文を使い、それもなければ（「表示しない」の文）候補から外す。
 */
export interface FillContext {
  readonly input: AdviceInput;
  /** 表示名（さんを付けない）。 */
  readonly nameOf: (p: PlayerId) => string;
}

type Resolver = (c: FillContext) => string | undefined;

/** 埋められない見込みの欄（付録B.1。12種）。差し込みなしの文を使う。 */
export const UNFILLABLE_SLOTS = [
  '理由',
  '状況要約',
  '違い',
  '前の発言',
  '前の意見',
  '今の意見',
  '争点',
  '話題',
  '確認点',
  '要点',
  '結論',
  '本意',
] as const;

const COLOR_JA: Record<Color, string> = { white: '白', black: '黒' };
const ROLE_JA: Record<ClaimableRole, string> = { seer: '占い師', medium: '霊能者', knight: '騎士' };

/** 人の名前（あなた自身は入れない。あなたが言う文なので、埋まらなければ差し込みなしの文になる）。 */
const name = (c: FillContext, p: PlayerId | undefined) =>
  p === undefined || p === c.input.you ? undefined : c.nameOf(p);
const list = (c: FillContext, ps: readonly PlayerId[]) => {
  const others = ps.filter((p) => p !== c.input.you);
  return others.length === 0 ? undefined : others.map((p) => `${c.nameOf(p)}さん`).join('、');
};
const latest = <T>(xs: readonly T[]): T | undefined => xs[xs.length - 1];
const alive = (b: Board, p: PlayerId) => b.status[p]?.alive !== false;

/** あなたの見立てで疑わしい順（あなた・仲間・あなたが白を知っている人・確白を除く）。 */
function suspects({ input: s }: FillContext): PlayerId[] {
  const skip = new Set([...mates(s), ...myWhites(s)]);
  return others(s)
    .filter((p) => !skip.has(p) && s.inference.players[p]?.status !== 'confirmedWhite')
    .sort((a, b) => (s.inference.players[b]?.wolf ?? 0) - (s.inference.players[a]?.wolf ?? 0));
}

/** 占い・霊能の自分の結果（いちばん新しいもの）。 */
const myLatest = (s: AdviceInput, kind: 'divine' | 'medium') =>
  latest(s.knowledge.privateResults.filter((r) => r.kind === kind)) as
    { readonly target: PlayerId; readonly result: Color } | undefined;

const publicLatest = (s: AdviceInput, result: Color) =>
  latest(s.board.results.filter((r) => r.kind === 'divine' && r.result === result));

function counter(s: AdviceInput): PlayerId | undefined {
  const mine = myClaim(s);
  if (mine === 'seer' || mine === 'medium' || mine === 'knight')
    return claimants(s, mine).find((p) => p !== s.you);
  return claimants(s, 'seer')[1];
}

/** 投票宣言と違う投票をした人（C-07）。 */
function violation(s: AdviceInput) {
  const f = s.findings.find((x) => x.id === 'C-07' && x.players[0] !== s.you);
  if (!f) return undefined;
  const voter = f.players[0]!;
  const declared = latest(s.board.declarations.filter((d) => d.by === voter))?.target;
  return { voter, declared, actual: f.params['B'] };
}

/** 占いと霊能の食い違い（C-09）。 */
function mismatch(s: AdviceInput) {
  const f = s.findings.find((x) => x.id === 'C-09');
  if (!f) return undefined;
  const [mediumBy, seerBy, target] = f.players as [PlayerId, PlayerId, PlayerId];
  const color = (kind: 'divine' | 'medium', by: PlayerId) =>
    latest(s.board.results.filter((r) => r.kind === kind && r.by === by && r.target === target))?.result;
  return { mediumBy, seerBy, target, divine: color('divine', seerBy), medium: color('medium', mediumBy) };
}

/** CO が役職の数より多い役職（ローラーの対象）。 */
function crowdedRole(s: AdviceInput): { role: ClaimableRole; count: number } | undefined {
  const roles: ClaimableRole[] = ['seer', 'medium', 'knight'];
  const over = roles
    .map((role) => ({ role, count: claimants(s, role).length }))
    .filter((r) => r.count >= 2 && r.count > s.regulation.roles[r.role]);
  return over.sort((a, b) => b.count - a.count)[0];
}

/** 盤面・推理・あなたの知識から埋められる欄（付録B.1。47種）。 */
export const SLOT_RESOLVERS: Readonly<Record<string, Resolver>> = {
  占い師A: (c) => {
    const m = mismatch(c.input);
    return name(c, m ? m.seerBy : claimants(c.input, 'seer')[0]);
  },
  占い師B: (c) => name(c, claimants(c.input, 'seer')[1]),
  霊能A: (c) => {
    const m = mismatch(c.input);
    return name(c, m ? m.mediumBy : claimants(c.input, 'medium')[0]);
  },
  霊能B: (c) => name(c, claimants(c.input, 'medium')[1]),
  対抗: (c) => name(c, counter(c.input)),
  対抗白先: (c) => {
    const rival = counter(c.input);
    return name(
      c,
      latest(
        c.input.board.results.filter((r) => r.kind === 'divine' && r.by === rival && r.result === 'white'),
      )?.target,
    );
  },
  白先: (c) => {
    const s = c.input;
    const mine = s.role === 'seer' ? latest(myWhites(s)) : undefined;
    return name(c, mine ?? publicLatest(s, 'white')?.target);
  },
  黒先: (c) => {
    const s = c.input;
    const mine =
      s.role === 'seer'
        ? latest(s.knowledge.privateResults.filter((r) => r.kind === 'divine' && r.result === 'black'))
            ?.target
        : undefined;
    return name(c, mine ?? publicLatest(s, 'black')?.target);
  },
  疑い先: (c) => name(c, suspects(c)[0]),
  次の候補: (c) => name(c, suspects(c)[1]),
  別の人: (c) => {
    const asker = latest(
      c.input.board.relations.filter((r) => r.to === c.input.you && r.type === 'question'),
    )?.from;
    return name(
      c,
      others(c.input).find((p) => p !== asker),
    );
  },
  候補A: (c) => name(c, candidates(c)[0]),
  候補B: (c) => name(c, candidates(c)[1]),
  処刑者: (c) => {
    const m = mismatch(c.input);
    return name(c, m ? m.target : latest(c.input.board.deaths.filter((d) => d.cause === 'execute'))?.target);
  },
  襲撃された人: (c) => name(c, latest(c.input.board.deaths.filter((d) => d.cause === 'attack'))?.target),
  無口な人: (c) => {
    const s = c.input;
    const talks = (p: PlayerId) => s.board.stats[p]?.talks ?? 0;
    const everyone = alivePlayers(s.board);
    const avg = everyone.reduce((n, p) => n + talks(p), 0) / Math.max(1, everyone.length);
    const quiet = others(s)
      .filter((p) => talks(p) <= Math.min(1, avg / 2) || (avg >= 2 && talks(p) <= avg / 2))
      .sort((a, b) => talks(a) - talks(b));
    return name(c, quiet[0]);
  },
  仲間: (c) =>
    name(
      c,
      mates(c.input).find((m) => alive(c.input.board, m)),
    ),
  仲間候補: (c) => name(c, violation(c.input)?.declared),
  占い先: (c) => {
    const s = c.input;
    if (s.role === 'seer') return name(c, myLatest(s, 'divine')?.target);
    const divined = new Set(s.board.results.filter((r) => r.kind === 'divine').map((r) => r.target));
    const seers = new Set(claimants(s, 'seer'));
    return name(
      c,
      suspects(c).find((p) => !divined.has(p) && !seers.has(p)),
    );
  },
  意見を変えた人: (c) =>
    name(c, latest(c.input.board.opinionChanges.filter((o) => o.from !== c.input.you))?.from),
  矛盾した人: (c) => {
    const ids = new Set(['C-03', 'C-04', 'C-05', 'C-06', 'C-07', 'C-08']);
    return name(c, c.input.findings.find((f) => ids.has(f.id) && f.players[0] !== c.input.you)?.players[0]);
  },
  宣言違反者: (c) => name(c, violation(c.input)?.voter),
  宣言先: (c) => name(c, violation(c.input)?.declared),
  実際の投票先: (c) => name(c, violation(c.input)?.actual),
  ライン相手A: (c) =>
    name(c, topLines(c.input.board, DEFAULT_LINE_WEIGHTS, { limit: 1, includeDead: false })[0]?.a),
  ライン相手B: (c) =>
    name(c, topLines(c.input.board, DEFAULT_LINE_WEIGHTS, { limit: 1, includeDead: false })[0]?.b),
  自分を疑う人: (c) =>
    name(
      c,
      latest(c.input.board.relations.filter((r) => r.to === c.input.you && r.type === 'suspect'))?.from,
    ),
  白い人: (c) => {
    const s = c.input;
    const whites = others(s).sort(
      (a, b) => (s.inference.players[a]?.wolf ?? 1) - (s.inference.players[b]?.wolf ?? 1),
    );
    return name(
      c,
      whites.find((p) => !mates(s).includes(p)),
    );
  },
  偽物候補: (c) => {
    const s = c.input;
    const pool = (['seer', 'medium'] as const).flatMap((role) =>
      claimants(s, role)
        .filter((p) => p !== s.you)
        .map((p) => ({ p, truth: s.inference.claimTruth[role][p] ?? 1 })),
    );
    if (pool.length < 2) return undefined;
    return name(c, pool.sort((a, b) => a.truth - b.truth)[0]?.p);
  },
  誘導者: (c) => {
    const s = c.input;
    const target = leadingTargets(s).includes(s.you) ? s.you : leadingTargets(s)[0];
    return name(
      c,
      declarationsOn(s.board, s.clock.day).find((d) => d.target === target && d.by !== s.you)?.by,
    );
  },
  次の人: (c) => {
    const ps = c.input.board.players;
    const i = ps.indexOf(c.input.you);
    for (let k = 1; k < ps.length; k++) {
      const p = ps[(i + k) % ps.length]!;
      if (alive(c.input.board, p)) return c.nameOf(p);
    }
    return undefined;
  },
  役職: (c) => {
    const r = crowdedRole(c.input);
    return r ? ROLE_JA[r.role] : undefined;
  },
  人数: (c) => crowdedRole(c.input)?.count.toString(),
  色: (c) => {
    const s = c.input;
    const kind = s.role === 'seer' ? 'divine' : s.role === 'medium' ? 'medium' : undefined;
    const r = kind && myLatest(s, kind);
    return r ? COLOR_JA[r.result] : undefined;
  },
  占い色: (c) => {
    const m = mismatch(c.input);
    return m?.divine && COLOR_JA[m.divine];
  },
  霊能色: (c) => {
    const m = mismatch(c.input);
    return m?.medium && COLOR_JA[m.medium];
  },
  残り人狼数: (c) => visibleWolvesAlive(c.input.board, c.input.regulation).toString(),
  初期人狼数: (c) => c.input.regulation.roles.werewolf.toString(),
  確定黒数: (c) =>
    (c.input.regulation.roles.werewolf - visibleWolvesAlive(c.input.board, c.input.regulation)).toString(),
  吊り数: (c) => remainingExecutions(alivePlayers(c.input.board).length).toString(),
  余裕: (c) => {
    const s = c.input;
    const spare =
      remainingExecutions(alivePlayers(s.board).length) - visibleWolvesAlive(s.board, s.regulation);
    return Math.max(0, spare).toString();
  },
  生存者数: (c) => alivePlayers(c.input.board).length.toString(),
  生存者: (c) => list(c, alivePlayers(c.input.board)),
  グレー一覧: (c) => {
    const s = c.input;
    const divined = new Set([
      ...s.board.results.filter((r) => r.kind === 'divine').map((r) => r.target),
      ...s.knowledge.privateResults.filter((r) => r.kind === 'divine').map((r) => r.target),
    ]);
    const roleClaimers = new Set(
      s.board.cos.filter((co) => co.withdrawnDay === undefined).map((co) => co.by),
    );
    return list(
      c,
      others(s).filter((p) => !divined.has(p) && !roleClaimers.has(p)),
    );
  },
  白一覧: (c) => list(c, myWhites(c.input)),
  護衛履歴: (c) =>
    list(
      c,
      c.input.knowledge.privateResults.filter((r) => r.kind === 'guard').map((r) => r.target),
    ),
  確定情報: (c) => {
    const s = c.input;
    const sure = others(s).filter((p) => s.inference.players[p]?.status !== 'estimate');
    return sure.length === 0
      ? undefined
      : sure
          .map(
            (p) =>
              `${c.nameOf(p)}さん（${s.inference.players[p]?.status === 'confirmedBlack' ? '黒' : '白'}）`,
          )
          .join('、');
  },
};

/** 決選・投票の候補（その日の投票宣言の多い順。なければ疑わしい順）。 */
function candidates(c: FillContext): PlayerId[] {
  const s = c.input;
  const counts = new Map<PlayerId, number>();
  for (const d of declarationsOn(s.board, s.clock.day)) counts.set(d.target, (counts.get(d.target) ?? 0) + 1);
  const declared = [...counts].sort((a, b) => b[1] - a[1]).map(([p]) => p);
  return [...new Set([...declared, ...suspects(c)])];
}

export type SlotKind = 'fillable' | 'unfillable';

/** 差し込み欄の分類（59種すべて）。 */
export function slotKind(slot: string): SlotKind | undefined {
  if (Object.hasOwn(SLOT_RESOLVERS, slot)) return 'fillable';
  return (UNFILLABLE_SLOTS as readonly string[]).includes(slot) ? 'unfillable' : undefined;
}

/** 使わない条件（構造化済み）に当たらないか。 */
export function usableFor(advice: Pick<Advice, 'conditions'>, input: AdviceInput): boolean {
  const { requireSelfRole, excludeSelfRoles } = advice.conditions;
  if (requireSelfRole !== undefined && input.role !== requireSelfRole) return false;
  return !excludeSelfRoles?.includes(input.role);
}

export interface FilledAdvice {
  readonly text: string;
  /** 差し込みなしの文を使ったか。 */
  readonly plain: boolean;
  readonly values: Readonly<Record<string, string>>;
}

/** 差し込みを埋めた文。使わない条件に当たるか、埋まらず代わりの文もなければ null。 */
export function fillAdvice(
  advice: Pick<Advice, 'text' | 'plainText' | 'slots' | 'conditions'>,
  ctx: FillContext,
): FilledAdvice | null {
  if (!usableFor(advice, ctx.input)) return null;
  const values: Record<string, string> = {};
  let complete = true;
  for (const slot of advice.slots) {
    const v = SLOT_RESOLVERS[slot]?.(ctx);
    if (v === undefined || v === '') complete = false;
    else values[slot] = v;
  }
  if (complete) {
    const text = advice.slots.reduce((t, slot) => t.split(`{${slot}}`).join(values[slot]), advice.text);
    return { text, plain: false, values };
  }
  if (advice.conditions.hideIfUnfilled || !advice.plainText) return null;
  return { text: advice.plainText, plain: true, values: {} };
}
