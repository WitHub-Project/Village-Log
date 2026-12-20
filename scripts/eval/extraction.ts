/**
 * 発言の評価セットの形式と採点（EVAL-01。設計 12.1、仕様 11.1）。
 * 1行1発言の JSONL。音声はリポジトリに入れない（DEC-12）ので、文字起こし（transcript）と、
 * 分かれば実際に話した文（reference。文字誤り率 CER の正解）だけを持つ。
 */
import { readFileSync } from 'node:fs';
import * as v from 'valibot';
import { UTTERANCE_CATEGORIES } from '../../src/domain/content';
import type { Fact, PlayerId } from '../../src/domain/types';
import { ruleClassifier } from '../../src/domain/utterance/classify';
import { compileDictionary, type NameEntry } from '../../src/domain/utterance/normalize';
import { understandUtterance, type Understanding } from '../../src/domain/utterance/understand';

/** 見本の名前（9人。A〜I）。 */
export const SAMPLE_NAMES: readonly NameEntry[] = [
  { id: 'A' as PlayerId, name: 'アリス', reading: 'ありす' },
  { id: 'B' as PlayerId, name: 'ユウマ', reading: 'ゆうま' },
  { id: 'C' as PlayerId, name: 'ハナ', reading: 'はな' },
  { id: 'D' as PlayerId, name: 'タク', reading: 'たく' },
  { id: 'E' as PlayerId, name: 'レン', reading: 'れん' },
  { id: 'F' as PlayerId, name: 'ミオ', reading: 'みお' },
  { id: 'G' as PlayerId, name: 'ケイ', reading: 'けい' },
  { id: 'H' as PlayerId, name: 'ルイ', reading: 'るい' },
  { id: 'I' as PlayerId, name: 'ソウ', reading: 'そう' },
];

const player = v.picklist(SAMPLE_NAMES.map((n) => n.id as string));

/** 正解の事実（talk を除く。採点では種類と主な項目だけを比べる）。 */
const ExpectedFact = v.looseObject({ kind: v.string() });

export const ExtractionRow = v.strictObject({
  id: v.string(),
  /** 文字起こし（音声認識の結果。手入力の評価では打った文）。 */
  transcript: v.string(),
  /** 実際に話した文（CER の正解。なければ CER を測らない）。 */
  reference: v.optional(v.string()),
  speaker: player,
  day: v.pipe(v.number(), v.integer(), v.minValue(1)),
  /** 直前の発言者・スワイプの相手（あれば）。 */
  lastSpeaker: v.optional(player),
  swipeTarget: v.optional(player),
  /** 話し手がすでに名乗っている役職（結果の報告を占いか霊能かに分ける）。 */
  claimedRole: v.optional(v.picklist(['seer', 'medium', 'knight'])),
  expected: v.strictObject({
    category: v.picklist(UTTERANCE_CATEGORIES),
    target: v.optional(player),
    facts: v.array(ExpectedFact),
  }),
});
export type ExtractionRow = v.InferOutput<typeof ExtractionRow>;

export function readExtractionSet(path: string): ExtractionRow[] {
  return readFileSync(path, 'utf8')
    .split('\n')
    .map((line, i) => [line.trim(), i + 1] as const)
    .filter(([line]) => line !== '' && !line.startsWith('//'))
    .map(([line, n]) => {
      const r = v.safeParse(ExtractionRow, JSON.parse(line));
      if (!r.success)
        throw new Error(
          `${path}:${n}: ${r.issues.map((x) => `${v.getDotPath(x) ?? ''} ${x.message}`).join('; ')}`,
        );
      return r.output;
    });
}

/** 文字誤り率（レーベンシュタイン距離 ÷ 正解の文字数。空白は除き、NFKC でそろえる）。 */
export function cer(reference: string, hypothesis: string): number {
  const norm = (s: string) => [...s.normalize('NFKC').replace(/\s+/g, '')];
  const r = norm(reference);
  const h = norm(hypothesis);
  if (r.length === 0) return h.length === 0 ? 0 : 1;
  let prev = Array.from({ length: h.length + 1 }, (_, j) => j);
  for (let i = 1; i <= r.length; i++) {
    const cur = [i];
    for (let j = 1; j <= h.length; j++)
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (r[i - 1] === h[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[h.length]! / r.length;
}

const KEY_FIELDS = ['kind', 'by', 'from', 'to', 'target', 'role', 'result', 'type'] as const;

/** 事実の比べるための鍵（種類と主な項目。日は比べない）。 */
export function factKey(f: Readonly<Record<string, unknown>>): string {
  return KEY_FIELDS.filter((k) => f[k] !== undefined)
    .map((k) => `${k}=${String(f[k])}`)
    .join('|');
}

export interface RowResult {
  readonly id: string;
  readonly category: { readonly expected: string; readonly got: string };
  readonly target: { readonly expected?: string; readonly got?: string };
  readonly facts: { readonly expected: readonly string[]; readonly got: readonly string[] };
  readonly cer?: number;
}

export interface ExtractionScore {
  readonly rows: number;
  readonly categoryAccuracy: number;
  /** 正解に対象がある発言のうち、対象が合った割合。 */
  readonly targetAccuracy: number;
  readonly factPrecision: number;
  readonly factRecall: number;
  readonly factF1: number;
  /** 正解の文がある発言の CER の平均（なければ undefined）。 */
  readonly meanCer?: number;
  /** 分類の取り違え（正解 → 結果: 件数）。 */
  readonly confusions: Readonly<Record<string, number>>;
}

export async function evaluateRow(
  row: ExtractionRow,
  names: readonly NameEntry[] = SAMPLE_NAMES,
): Promise<RowResult> {
  const u: Understanding = await understandUtterance(
    {
      text: row.transcript,
      speaker: row.speaker as PlayerId,
      day: row.day,
      names,
      dictionary: compileDictionary([]),
      ...(row.lastSpeaker ? { lastSpeaker: row.lastSpeaker as PlayerId } : {}),
      ...(row.swipeTarget ? { swipeTarget: row.swipeTarget as PlayerId } : {}),
      ...(row.claimedRole ? { claimedRole: row.claimedRole } : {}),
    },
    ruleClassifier(),
  );
  const got = u.facts.map((f) => f.fact).filter((f: Fact) => f.kind !== 'talk');
  return {
    id: row.id,
    category: { expected: row.expected.category, got: u.category },
    target: {
      ...(row.expected.target ? { expected: row.expected.target } : {}),
      ...(u.target ? { got: u.target } : {}),
    },
    facts: {
      // 関係（from・to）以外の事実は、話し手を by にする
      expected: row.expected.facts
        .map((f) => factKey(f.kind === 'relation' ? f : { by: row.speaker, ...f }))
        .sort(),
      got: got.map((f) => factKey(f as unknown as Record<string, unknown>)).sort(),
    },
    ...(row.reference !== undefined ? { cer: cer(row.reference, row.transcript) } : {}),
  };
}

export function score(results: readonly RowResult[]): ExtractionScore {
  const n = results.length;
  const ratio = (a: number, b: number) => (b === 0 ? 1 : a / b);
  const withTarget = results.filter((r) => r.target.expected !== undefined);
  let tp = 0;
  let expectedCount = 0;
  let gotCount = 0;
  for (const r of results) {
    const left = [...r.facts.got];
    for (const e of r.facts.expected) {
      const i = left.indexOf(e);
      if (i >= 0) {
        tp++;
        left.splice(i, 1);
      }
    }
    expectedCount += r.facts.expected.length;
    gotCount += r.facts.got.length;
  }
  const precision = ratio(tp, gotCount);
  const recall = ratio(tp, expectedCount);
  const cers = results.flatMap((r) => (r.cer === undefined ? [] : [r.cer]));
  const confusions: Record<string, number> = {};
  for (const r of results)
    if (r.category.expected !== r.category.got) {
      const k = `${r.category.expected} → ${r.category.got}`;
      confusions[k] = (confusions[k] ?? 0) + 1;
    }
  return {
    rows: n,
    categoryAccuracy: ratio(results.filter((r) => r.category.expected === r.category.got).length, n),
    targetAccuracy: ratio(
      withTarget.filter((r) => r.target.got === r.target.expected).length,
      withTarget.length,
    ),
    factPrecision: precision,
    factRecall: recall,
    factF1: precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall),
    ...(cers.length ? { meanCer: cers.reduce((a, b) => a + b, 0) / cers.length } : {}),
    confusions,
  };
}
