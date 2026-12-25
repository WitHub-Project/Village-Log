import type { CpuLine, CpuSlot, LineGender } from '../content';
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
  /** 最近使ったセットの減点（recencyPenalty から作る）。 */
  readonly penaltyOf?: (setId: string) => number;
  /** その人の、セットごとの選びやすさ（状況判定の強さに足す）。 */
  readonly tastes?: Readonly<Record<string, number>>;
  /** 使わない文（きょうもう言われた文など）。 */
  readonly skip?: (setId: string, mentions: readonly PlayerId[]) => boolean;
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

/** 同じ人が使った直後の減点と、半分になるまでの発言の数。 */
export const OWN_PENALTY = { base: 0.6, half: 30 } as const;
/** ほかの人が使った直後の減点（同じ言い回しが続かないように）。 */
export const OTHERS_PENALTY = { base: 0.3, half: 6 } as const;

/** 最近使ったセットの減点（使った直後が base、half 件の発言ごとに半分）。 */
export function recencyPenalty(
  linesAgo: number | undefined,
  p: { readonly base: number; readonly half: number } = OWN_PENALTY,
): number {
  if (linesAgo === undefined) return 0;
  return p.base * 0.5 ** (Math.max(0, linesAgo) / p.half);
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
    if (!filled || input.skip?.(c.set.id, filled.mentions)) return [];
    return [
      {
        c,
        line,
        filled,
        score: c.match.strength + (input.tastes?.[c.set.id] ?? 0) - (input.penaltyOf?.(c.set.id) ?? 0),
      },
    ];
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
