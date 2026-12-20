import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { UTTERANCE_GROUPS } from '../../src/domain/utterance/categories';
import { buildDataset, DATASET_PATH, distribution, heldoutSets, toJsonl } from './dataset';

const root = resolve(import.meta.dirname, '../..');

describe('発言分類の初期データ（CNT-10）', () => {
  it('CPU セリフとアドバイスの発話例から作り、書いてあるファイルと一致する', async () => {
    const rows = await buildDataset(root);
    expect(toJsonl(rows)).toBe(readFileSync(resolve(root, DATASET_PATH), 'utf8'));
    expect(rows.filter((r) => r.source === 'cpuLine').length).toBeGreaterThan(1400);
    expect(rows.some((r) => r.source === 'advice' && r.label === null)).toBe(true);
    expect(rows.every((r) => !r.text.includes('{'))).toBe(true);
    expect(new Set(rows.map((r) => r.text)).size).toBe(rows.length);
    // 仕様 5.2 の22分類がすべて学習用に入る
    const dist = distribution(rows);
    for (const label of Object.values(UTTERANCE_GROUPS).flat())
      expect(dist[label]?.train, label).toBeGreaterThan(0);
  });
  it('確認用はセット単位で、分類ごとに約2割（2セット以上なら最低1）', async () => {
    const rows = await buildDataset(root);
    const splitsOfSet = new Map<string, Set<string>>();
    for (const r of rows.filter((x) => x.source === 'cpuLine')) {
      const set = r.id.split('-').slice(0, 2).join('-');
      splitsOfSet.set(set, (splitsOfSet.get(set) ?? new Set()).add(r.split));
    }
    for (const splits of splitsOfSet.values()) expect(splits.size).toBe(1);
    const sets = [
      { id: 'a', label: 'co' as const },
      { id: 'b', label: 'co' as const },
      { id: 'c', label: 'chat' as const },
    ];
    expect(heldoutSets(sets).size).toBe(1);
    expect(heldoutSets(sets).has('c')).toBe(false);
  });
});
