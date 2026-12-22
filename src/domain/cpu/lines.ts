import type { CpuLine, CpuLineCategory, CpuSlot, LineGender } from '../content';
import { pick, type Rng } from '../gm/rng';
import { ROLE_LABELS, type Gender, type Personality, type PlayerId } from '../types';
import { utteranceCategoryOf } from '../utterance/categories';
import type { CpuIntent } from './intent';
import type { SituationCandidate } from './situations';

/**
 * セリフの選択と差し込み（設計 7.3。CPU-12）。候補のセットから、状況判定の強さと最近使ったかの減点で1つ選び、
 * 性格×性別で1文に決めて差し込む。埋め込みは使わない（GAP-06・ADR 0006）。
 */
export interface LineChoiceInput {
  readonly intent: CpuIntent;
  readonly candidates: readonly SituationCandidate[];
  readonly personality: Personality;
  readonly gender: Gender;
  /** 最近使ったセット（セット ID → 使ってからのラウンド数。0 が直前）。 */
  readonly recentSets?: ReadonlyMap<string, number>;
  /** 今日ほかの CPU も含めて使われたセット（セット ID → 回数）。同じ言い回しが続かないように避ける。 */
  readonly heardSets?: ReadonlyMap<string, number>;
  readonly rng: Rng;
  /** 表示名（敬称は本文に含むので名前だけ）。 */
  readonly nameOf: (p: PlayerId) => string;
}

export interface ChosenLine {
  readonly setId: string;
  readonly lineId: string;
  readonly text: string;
  /** 盤面に記録するときの発言の分類（セットの状況タグで決まる）。 */
  readonly utterance: CpuIntent['utterance'];
  /** 差し込んだ人（対象・対象2・対象3）。 */
  readonly mentions: readonly PlayerId[];
}

/** 自分が最近使ったセットの減点（直前 0.9、そこから1ラウンドごとに 0.85 倍。5ラウンドの1日のあいだは避ける。ADR 0024）。 */
export function recencyPenalty(roundsAgo: number | undefined): number {
  if (roundsAgo === undefined) return 0;
  return 0.9 * 0.85 ** Math.max(0, roundsAgo);
}

/** 今日もう誰かが使った言い回しの減点（1回ごとに 0.2。2回分まで）。CO・結果・投票宣言は同じ形でよいので引かない。 */
export function heardPenalty(times: number | undefined, category: CpuLineCategory): number {
  if (!times || category === 'roleCo' || category === 'resultReport' || category === 'voteDeclare') return 0;
  return 0.2 * Math.min(2, times);
}

const SLOT_NAMES: Readonly<Record<CpuSlot, string>> = {
  target: '対象',
  target2: '対象2',
  target3: '対象3',
  count: '数',
  color: '色',
  role: '役職',
};

/** 性格×性別で1文（兼用か自分の性別）。 */
export function lineFor(
  lines: readonly CpuLine[],
  personality: Personality,
  gender: Gender,
): CpuLine | undefined {
  const ok = (g: LineGender) => g === 'any' || g === gender;
  return lines.find((l) => l.personality === personality && ok(l.gender));
}

/** 差し込む値。埋まらない欄があれば undefined。 */
function fill(
  slots: readonly CpuSlot[],
  intent: CpuIntent,
  c: SituationCandidate,
  nameOf: (p: PlayerId) => string,
) {
  const people: Partial<Record<CpuSlot, PlayerId>> = {
    ...((c.match.target ?? intent.target) !== undefined ? { target: c.match.target ?? intent.target } : {}),
    ...((c.match.target2 ?? intent.target2) !== undefined
      ? { target2: c.match.target2 ?? intent.target2 }
      : {}),
    ...(c.match.target3 !== undefined ? { target3: c.match.target3 } : {}),
  };
  const values: Partial<Record<CpuSlot, string>> = {};
  for (const slot of slots) {
    if (slot === 'target' || slot === 'target2' || slot === 'target3') {
      const p = people[slot];
      if (p === undefined) return undefined;
      values[slot] = nameOf(p);
    } else if (slot === 'color') {
      const color = c.match.color ?? intent.result?.color;
      if (!color) return undefined;
      values.color = color === 'black' ? '黒' : '白';
    } else if (slot === 'role') {
      const role = c.match.role ?? intent.claimRole;
      if (!role) return undefined;
      values.role = ROLE_LABELS[role];
    } else {
      if (c.match.count === undefined) return undefined;
      values.count = String(c.match.count);
    }
  }
  const mentions = (['target', 'target2', 'target3'] as const)
    .filter((s) => slots.includes(s))
    .map((s) => people[s]!);
  return { values, mentions };
}

/** セリフを1つ選ぶ。使える候補がなければ undefined。 */
export function chooseLine(input: LineChoiceInput): ChosenLine | undefined {
  const usable = input.candidates.flatMap((c) => {
    const line = lineFor(c.set.lines, input.personality, input.gender);
    if (!line) return [];
    const filled = fill(line.slots, input.intent, c, input.nameOf);
    if (!filled) return [];
    // 話題の決まった質問への答えは、言い回しの重なりより、かみ合うことを優先する
    const weight = input.intent.topic !== undefined ? 0.3 : 1;
    const score =
      c.match.strength -
      weight *
        (recencyPenalty(input.recentSets?.get(c.set.id)) +
          heardPenalty(input.heardSets?.get(c.set.id), c.set.category));
    return [{ c, line, filled, score }];
  });
  if (usable.length === 0) return undefined;
  const best = Math.max(...usable.map((u) => u.score));
  const chosen = pick(
    input.rng,
    usable.filter((u) => u.score >= best - 1e-9),
  );
  let text = chosen.line.text;
  for (const [slot, value] of Object.entries(chosen.filled.values) as [CpuSlot, string][])
    text = text.replaceAll(`{${SLOT_NAMES[slot]}}`, value);
  return {
    setId: chosen.c.set.id,
    lineId: chosen.line.id,
    text,
    utterance: utteranceCategoryOf(chosen.c.set.category, chosen.c.set.situationTag),
    mentions: chosen.filled.mentions,
  };
}
