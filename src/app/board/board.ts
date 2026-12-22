import { buildBoard, votesOn, type Board } from '@domain/board/board';
import type { FactLog } from '@domain/board/log';
import type { RulesContent } from '@domain/content';
import { initialKnowledge } from '@domain/gm/deal';
import { detectContradictions, formatFinding } from '@domain/inference/contradictions';
import { DEFAULT_LINE_WEIGHTS, topLines } from '@domain/inference/lines';
import { weighInference, type Assessment } from '@domain/inference/weights';
import {
  EMPTY_KNOWLEDGE,
  ROLE_LABELS,
  type GameId,
  type Knowledge,
  type PlayerId,
  type Regulation,
  type Role,
} from '@domain/types';
import { loadSavedGame } from '@storage/games';
import { createSecretVault } from '@storage/secret-vault';
import { getSetting, putSetting, type VillageLogDb } from '@storage/schema';
import { appContent, contentOf } from '../content/store';
import { calledName } from '../shared/names';
import { appDb } from '../shell';

/**
 * 盤面（UI-07。仕様 5.4・8、F-08〜F-10）。CO 表・生死・投票の結果（UX-14）・人狼度（推定・5%刻み・根拠1行・確定）・
 * ライン候補・矛盾。
 * 推理はあなたの知識と公開の事実だけから出す。ソロの対戦モードの進行中は人狼度と矛盾を出さず、メモ欄にする。
 */
export interface BoardInput {
  readonly players: readonly PlayerId[];
  readonly names: Readonly<Record<PlayerId, string>>;
  readonly you?: PlayerId;
  readonly log: FactLog;
  readonly regulation: Regulation;
  readonly knowledge: Knowledge;
  readonly rules: Pick<
    RulesContent,
    'features' | 'hiddenRoleWeights' | 'lineWeights' | 'displayStep' | 'contradictions'
  >;
  readonly showInference: boolean;
}

export interface CoRow {
  readonly role: string;
  readonly claimants: readonly {
    readonly name: string;
    readonly alive: boolean;
    readonly withdrawn: boolean;
    readonly results: readonly string[];
  }[];
}

export interface BoardPlayer {
  readonly id: string;
  readonly name: string;
  readonly you: boolean;
  readonly alive: boolean;
  /** 「1日目に処刑」など。 */
  readonly death?: string;
  /** 0〜1（表示用。5%刻み）。 */
  readonly wolf?: number;
  /** 「推定 35%」「確定 人狼」「確定 人間」。 */
  readonly label?: string;
  readonly reason?: string;
}

/** 1回の投票の結果（UX-14）。決選は別の回として、同じ日の最初の投票の次に並べる。 */
export interface VoteRound {
  readonly day: number;
  readonly runoff: boolean;
  /** 1票でも入った人。票の多い順（同数は席の順）。 */
  readonly targets: readonly {
    readonly name: string;
    readonly count: number;
    /** この投票で処刑された。 */
    readonly executed: boolean;
    /** 入れた人（席の順）。 */
    readonly voters: readonly string[];
  }[];
  /** 処刑が決まらなかったときの成り行き。 */
  readonly undecided?: 'runoff' | 'noExecution';
}

export interface BoardView {
  readonly showInference: boolean;
  /** 確定情報が少なく人狼度を出さない（仕様 5.7）。 */
  readonly insufficient: boolean;
  /** 内訳が0件（入力の誤りかもしれない）。 */
  readonly zero: boolean;
  readonly co: readonly CoRow[];
  readonly players: readonly BoardPlayer[];
  /** これまでの投票の結果（日の順）。 */
  readonly votes: readonly VoteRound[];
  readonly lines: readonly { readonly a: string; readonly b: string; readonly weight: number }[];
  readonly findings: readonly { readonly severity: string; readonly text: string }[];
}

const DEATH = { execute: '処刑', attack: '襲撃', suddenDeath: '突然死' } as const;
const COLOR = { white: '白', black: '黒' } as const;
const CO_ORDER: Role[] = ['seer', 'medium', 'knight', 'villager', 'werewolf', 'madman'];

function reasonOf(a: Assessment, input: BoardInput): string | undefined {
  if (a.status === 'confirmedBlack') return '結果から人狼と確定';
  if (a.status === 'confirmedWhite') return '結果から人間と確定';
  const strength = (e: Assessment['evidence'][number]) =>
    Math.abs(Math.log(input.rules.features[e.feature]?.multiplier ?? 1)) * e.count;
  const top = [...a.evidence].sort((x, y) => strength(y) - strength(x))[0];
  if (!top) return undefined;
  const template = input.rules.features[top.feature]?.reason ?? top.feature;
  return top.related === undefined
    ? template
    : template.split('{A}').join(input.names[top.related] ?? top.related);
}

/** 全部の日の投票を、入れられた人ごとにまとめる。 */
function voteRounds(board: Board, nameOf: (p: PlayerId) => string): VoteRound[] {
  const days = [...new Set(board.votes.map((v) => v.day))].sort((a, b) => a - b);
  return days.flatMap((day) => {
    const executed = board.deaths.find((d) => d.cause === 'execute' && d.day === day)?.target;
    const hasRunoff = votesOn(board, day, true).length > 0;
    return [false, true].flatMap((runoff): VoteRound[] => {
      const votes = votesOn(board, day, runoff);
      if (votes.length === 0) return [];
      const decided = runoff || !hasRunoff;
      const targets = board.players
        .map((p) => ({
          p,
          voters: board.players.filter((q) => votes.some((v) => v.by === q && v.target === p)),
        }))
        .filter((t) => t.voters.length > 0)
        .sort((a, b) => b.voters.length - a.voters.length);
      const tied = targets[1]?.voters.length === targets[0]?.voters.length;
      return [
        {
          day,
          runoff,
          targets: targets.map((t) => ({
            name: nameOf(t.p),
            count: t.voters.length,
            executed: decided && t.p === executed,
            voters: t.voters.map(nameOf),
          })),
          ...(tied && !(decided && executed) ? { undecided: runoff ? 'noExecution' : 'runoff' } : {}),
        },
      ];
    });
  });
}

export function boardView(input: BoardInput): BoardView {
  const board = buildBoard(input.players, input.log);
  const nameOf = (p: PlayerId) => input.names[p] ?? String(p);

  const co: CoRow[] = CO_ORDER.flatMap((role) => {
    const cos = board.cos.filter((c) => c.role === role);
    if (cos.length === 0) return [];
    return [
      {
        role: ROLE_LABELS[role],
        claimants: cos.map((c) => ({
          name: nameOf(c.by),
          alive: board.status[c.by]?.alive ?? true,
          withdrawn: c.withdrawnDay !== undefined,
          results: board.results
            .filter((r) => r.by === c.by)
            .map((r) => `${r.day}日目 ${nameOf(r.target)} ${COLOR[r.result]}`),
        })),
      },
    ];
  });

  const w = input.showInference
    ? weighInference(board, input.knowledge, input.regulation, {
        features: input.rules.features,
        hiddenRoleWeights: input.rules.hiddenRoleWeights,
        lineWeights: input.rules.lineWeights,
        displayStep: input.rules.displayStep,
      })
    : undefined;
  const showWolf = w !== undefined && !w.insufficient && !w.zero;

  const players = input.players.map((p): BoardPlayer => {
    const st = board.status[p];
    const a = w?.players[p];
    const you = p === input.you;
    return {
      id: p,
      name: nameOf(p),
      you,
      alive: st?.alive ?? true,
      ...(st?.death ? { death: `${st.death.day}日目に${DEATH[st.death.cause]}` } : {}),
      ...(showWolf && a && !you
        ? {
            wolf: a.display,
            label:
              a.status === 'confirmedBlack'
                ? '確定 人狼'
                : a.status === 'confirmedWhite'
                  ? '確定 人間'
                  : `推定 ${Math.round(a.display * 100)}%`,
            ...(reasonOf(a, input) ? { reason: reasonOf(a, input)! } : {}),
          }
        : {}),
    };
  });

  const lines = input.showInference
    ? topLines(board, input.rules.lineWeights ?? DEFAULT_LINE_WEIGHTS, { limit: 5 }).map((l) => ({
        a: nameOf(l.a),
        b: nameOf(l.b),
        weight: l.weight,
      }))
    : [];
  const findings =
    w !== undefined
      ? detectContradictions({
          board,
          regulation: input.regulation,
          config: input.rules.contradictions,
          knowledge: input.knowledge,
          inference: w.base,
        }).map((f) => ({
          severity: f.severity,
          text: formatFinding(f, input.rules.contradictions[f.id]?.message ?? f.id, (p) =>
            calledName(nameOf(p)),
          ),
        }))
      : [];

  return {
    showInference: input.showInference,
    insufficient: w?.insufficient ?? false,
    zero: w?.zero ?? false,
    co,
    players,
    votes: voteRounds(board, nameOf),
    lines,
    findings,
  };
}

// ---- 保存から読む ----

const memoKey = (id: string) => `boardMemo:${id}`;

export interface LoadedBoard {
  readonly view: BoardView;
  readonly pillar: 'solo' | 'real';
  /** ソロの対戦モードの進行中（推理を出さずメモにする）。 */
  readonly memoMode: boolean;
  readonly memo: string;
}

export async function loadBoard(gameId: string, db?: VillageLogDb): Promise<LoadedBoard | undefined> {
  const d = db ?? (await appDb());
  const id = gameId as GameId;
  const saved = await loadSavedGame(d, id);
  if (!saved) return undefined;
  const g = saved.game;
  const players = [...saved.players].sort((a, b) => (a.seat ?? 0) - (b.seat ?? 0));
  const ids = players.map((p) => p.id);
  const you = g.you;
  // あなたの知識: ソロは秘匿状態から（進行中は暗号化、終わったら平文）、リアルは自分の席だけ
  let knowledge: Knowledge = you ? { ...EMPTY_KNOWLEDGE, self: you } : EMPTY_KNOWLEDGE;
  if (g.pillar === 'solo' && you) {
    const all = await createSecretVault(d)
      .open<Record<PlayerId, Knowledge>>(id, 'knowledge')
      .catch(() => undefined);
    const roles = Object.fromEntries(players.flatMap((p) => (p.role ? [[p.id, p.role]] : [])));
    knowledge =
      all?.[you] ??
      (Object.keys(roles).length === ids.length ? initialKnowledge(ids, roles)[you]! : knowledge);
  }
  if (g.pillar === 'real')
    knowledge = (await d.knowledge.where('gameId').equals(gameId).first())?.knowledge ?? knowledge;
  const memoMode = g.pillar === 'solo' && g.mode === 'battle' && g.status === 'playing';
  const rules = contentOf(await appContent(), 'rules');
  const view = boardView({
    players: ids,
    names: Object.fromEntries(players.map((p) => [p.id, p.name])),
    ...(you ? { you } : {}),
    log: saved.log,
    regulation: g.regulation,
    knowledge,
    rules,
    showInference: !memoMode,
  });
  return {
    view,
    pillar: g.pillar,
    memoMode,
    memo: await getSetting<string>(d, memoKey(gameId), ''),
  };
}

export async function saveBoardMemo(gameId: string, text: string, db?: VillageLogDb): Promise<void> {
  await putSetting(db ?? (await appDb()), memoKey(gameId), text);
}
