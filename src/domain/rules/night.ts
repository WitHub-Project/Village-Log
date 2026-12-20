import { invariant } from '../shared/assert';
import {
  isWolf,
  type Fact,
  type NightAction,
  type NightActionKind,
  type PlayerId,
  type PrivateResult,
  type Regulation,
  type Role,
} from '../types';

/**
 * 夜の行動と解決（設計 4.2・仕様 6.1。RULE-02）。
 * 夜 d（初日の夜は 0）の行動は NightAction の day を d にし、結果（襲撃・占い・霊能・護衛の記録）は朝 d+1 の日付にする。
 */
export interface NightContext {
  /** 夜の日（初日の夜は 0）。 */
  readonly day: number;
  readonly regulation: Regulation;
  /** 本当の役職（GM だけが知る）。 */
  readonly roles: ReadonlyMap<PlayerId, Role>;
  readonly alive: ReadonlySet<PlayerId>;
  /** 騎士が前の夜に守った人（連続ガードの制限）。 */
  readonly previousGuard?: PlayerId;
  /** その日に処刑された人（霊能者が夜に知る）。 */
  readonly executed?: PlayerId;
}

export interface RequiredAction {
  readonly kind: NightActionKind;
  /** 行動できる人（襲撃は人狼のだれか1人が、まとめた1件を出す）。 */
  readonly actors: readonly PlayerId[];
}

function aliveWith(ctx: NightContext, role: Role): PlayerId[] {
  return [...ctx.alive].filter((p) => ctx.roles.get(p) === role);
}

/** その夜に必要な行動。 */
export function requiredNightActions(ctx: NightContext): RequiredAction[] {
  const first = ctx.day === 0;
  const out: RequiredAction[] = [];
  const wolves = aliveWith(ctx, 'werewolf');
  if (wolves.length > 0 && (!first || ctx.regulation.firstNightAttack))
    out.push({ kind: 'attack', actors: wolves });
  const seers = aliveWith(ctx, 'seer');
  if (seers.length > 0 && (!first || ctx.regulation.firstNightSeer === 'free'))
    out.push({ kind: 'divine', actors: seers });
  const knights = aliveWith(ctx, 'knight');
  if (knights.length > 0 && !first) out.push({ kind: 'guard', actors: knights });
  return out;
}

/** 夜の行動が有効か。理由を返す（有効なら null）。 */
export function validateNightAction(ctx: NightContext, action: NightAction): string | null {
  if (action.day !== ctx.day) return '夜の日が違う';
  const required = requiredNightActions(ctx).find((r) => r.kind === action.kind);
  if (!required) return 'この夜にはできない行動';
  if (!required.actors.includes(action.actor)) return 'この行動をできる人ではない';
  if (!ctx.alive.has(action.target)) return '対象が生きていない';
  if (action.target === action.actor) return '自分は対象にできない';
  if (action.kind === 'attack' && isWolf(ctx.roles.get(action.target)!)) return '人狼は襲撃できない';
  if (action.kind === 'guard' && !ctx.regulation.consecutiveGuard && ctx.previousGuard === action.target)
    return '同じ人を続けて守れない';
  return null;
}

export interface NightResolution {
  /** 襲撃された人（護衛で防いだときも入る）。 */
  readonly attackTarget?: PlayerId;
  readonly guarded?: PlayerId;
  /** 亡くなった人。 */
  readonly victim?: PlayerId;
  /** 平和な朝（襲撃がない、または護衛が成功した）。 */
  readonly peaceful: boolean;
  /** 朝に公開する事実（襲撃による死）。 */
  readonly publicFacts: readonly Fact[];
  /** 本人だけに伝える結果（占い・霊能・護衛）。 */
  readonly privateResults: ReadonlyMap<PlayerId, readonly PrivateResult[]>;
}

/** 夜の行動をまとめて解決する。行動は validateNightAction を通したものを渡す。 */
export function resolveNight(ctx: NightContext, actions: readonly NightAction[]): NightResolution {
  for (const a of actions) {
    const reason = validateNightAction(ctx, a);
    invariant(reason === null, `無効な夜の行動（${a.kind}・${a.actor}→${a.target}）: ${reason}`);
  }
  const last = (kind: NightActionKind) => actions.filter((a) => a.kind === kind).at(-1);
  const attack = last('attack');
  const guard = last('guard');
  const morning = ctx.day + 1;
  const priv = new Map<PlayerId, PrivateResult[]>();
  const add = (p: PlayerId, r: PrivateResult) => priv.set(p, [...(priv.get(p) ?? []), r]);

  for (const d of actions.filter((a) => a.kind === 'divine'))
    add(d.actor, {
      kind: 'divine',
      day: morning,
      by: d.actor,
      target: d.target,
      result: isWolf(ctx.roles.get(d.target)!) ? 'black' : 'white',
    });
  if (ctx.executed !== undefined)
    for (const m of aliveWith(ctx, 'medium'))
      add(m, {
        kind: 'medium',
        day: morning,
        by: m,
        target: ctx.executed,
        result: isWolf(ctx.roles.get(ctx.executed)!) ? 'black' : 'white',
      });
  if (guard) add(guard.actor, { kind: 'guard', day: morning, by: guard.actor, target: guard.target });

  const attackTarget = attack?.target;
  const guarded = guard?.target;
  const victim = attackTarget !== undefined && attackTarget !== guarded ? attackTarget : undefined;
  return {
    ...(attackTarget !== undefined ? { attackTarget } : {}),
    ...(guarded !== undefined ? { guarded } : {}),
    ...(victim !== undefined ? { victim } : {}),
    peaceful: victim === undefined,
    publicFacts: victim !== undefined ? [{ kind: 'attack', day: morning, target: victim }] : [],
    privateResults: priv,
  };
}
