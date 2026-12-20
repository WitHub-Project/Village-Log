import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CpuLinesContent, UtteranceCategory } from '../../src/domain/content';
import { utteranceCategoryOf } from '../../src/domain/utterance/categories';
import { readWorkbook } from '../content/xlsx';

/**
 * 発言分類の初期データ（CNT-10。仕様 5.2）。CPU セリフを NLU-03 の対応表で分類ラベル付きの例文にし、
 * アドバイス本文の「」内の発話例をラベルなしで加える。セット単位で学習用と確認用（held-out）に分ける。
 */
export interface DatasetRow {
  readonly id: string;
  readonly text: string;
  /** 分類（アドバイスの発話例は人がラベルを付けるまで null）。 */
  readonly label: UtteranceCategory | null;
  readonly source: 'cpuLine' | 'advice';
  readonly split: 'train' | 'heldout' | 'unlabeled';
}

export const DATASET_PATH = 'eval/datasets/utterances.seed.jsonl';
/** 確認用に回す割合（セットごと）。 */
export const HELDOUT_RATE = 0.2;
/** 差し込み欄を埋める仮の値。 */
export const PLACEHOLDERS: Readonly<Record<string, string>> = {
  対象: 'アリス',
  対象2: 'ユウマ',
  対象3: 'ハナ',
  数: '2',
  色: '黒',
  役職: '占い師',
};

const fillSlots = (text: string) =>
  text.replace(/\{([^}]+)\}/g, (all, key: string) => PLACEHOLDERS[key] ?? all);

const hashOf = (id: string) => createHash('sha256').update(id).digest('hex');

/**
 * 確認用に回すセット。分類ごとにセット ID のハッシュ順で約2割（2セット以上ある分類は最低1セット）。
 * セット単位なので、同じ状況の言い回し違いが学習用と確認用の両方に入らない。
 */
export function heldoutSets(sets: readonly { id: string; label: UtteranceCategory }[]): Set<string> {
  const byLabel = new Map<UtteranceCategory, string[]>();
  for (const s of sets) byLabel.set(s.label, [...(byLabel.get(s.label) ?? []), s.id]);
  const out = new Set<string>();
  for (const ids of byLabel.values()) {
    if (ids.length < 2) continue;
    const n = Math.max(1, Math.round(ids.length * HELDOUT_RATE));
    for (const id of [...ids].sort((a, b) => (hashOf(a) < hashOf(b) ? -1 : 1)).slice(0, n)) out.add(id);
  }
  return out;
}

export async function buildDataset(root: string): Promise<DatasetRow[]> {
  const lines = JSON.parse(readFileSync(join(root, 'content/cpu-lines.v2.json'), 'utf8')) as CpuLinesContent;
  const rows: DatasetRow[] = [];
  const seen = new Set<string>();
  const heldout = heldoutSets(
    lines.sets.map((s) => ({ id: s.id, label: utteranceCategoryOf(s.category, s.situationTag) })),
  );
  for (const set of lines.sets) {
    const label = utteranceCategoryOf(set.category, set.situationTag);
    const split = heldout.has(set.id) ? 'heldout' : 'train';
    for (const line of set.lines) {
      const text = fillSlots(line.text);
      if (text.includes('{')) throw new Error(`${line.id}: 埋められない差し込み欄: ${line.text}`);
      if (seen.has(text)) continue;
      seen.add(text);
      rows.push({ id: line.id, text, label, source: 'cpuLine', split });
    }
  }
  const book = await readWorkbook(join(root, 'content-src/advices.v1.xlsx'));
  for (const { cells } of book.rows('定型文')) {
    const quotes = [...(cells['本文'] ?? '').matchAll(/「([^」]+)」/g)].map((m) => m[1]!.trim());
    quotes.forEach((q, i) => {
      // 差し込み欄つき・短い語（役職名など）は発話例ではない
      if (q.includes('{') || q.length < 6 || seen.has(q)) return;
      seen.add(q);
      rows.push({
        id: `${cells['文ID']}-q${i + 1}`,
        text: q,
        label: null,
        source: 'advice',
        split: 'unlabeled',
      });
    });
  }
  return rows;
}

export const toJsonl = (rows: readonly DatasetRow[]): string =>
  rows.map((r) => JSON.stringify(r)).join('\n') + '\n';

export function distribution(
  rows: readonly DatasetRow[],
): Record<string, { train: number; heldout: number }> {
  const out: Record<string, { train: number; heldout: number }> = {};
  for (const r of rows) {
    if (r.label === null || r.split === 'unlabeled') continue;
    (out[r.label] ??= { train: 0, heldout: 0 })[r.split]++;
  }
  return out;
}
