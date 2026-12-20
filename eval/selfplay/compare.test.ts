import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compareTable, readReports } from './compare';
import type { ComboSummary } from './selfplay';

const summary = (preset: string, rate: number): ComboSummary => ({
  preset,
  difficulty: 'normal',
  games: 100,
  villageWins: rate * 100,
  villageWinRate: rate,
  breakdowns: { stall: 0, exception: 0, lineFailure: 0 },
  wolvesInTopRate: 0.4,
  averageDays: 4,
  averageMs: 15,
  examples: [],
});

describe('毎夜の自動対戦の比較（OPS-02）', () => {
  it('前回との差を表にする', () => {
    const t = compareTable([summary('9人村', 0.5)], [summary('9人村', 0.55), summary('12人村', 0.4)]);
    expect(t).toContain('| 9人村 | normal | 100 | 55.0% | +5.0 | 0 |');
    expect(t).toContain('| 12人村 | normal | 100 | 40.0% | — |');
    expect(compareTable([], [summary('9人村', 0.5)])).toContain('初回');
  });
  it('フォルダの結果を読む（なければ空）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'selfplay-'));
    writeFileSync(join(dir, 'a.json'), JSON.stringify({ summaries: [summary('9人村', 0.5)] }));
    writeFileSync(join(dir, 'note.txt'), 'x');
    expect(readReports(dir)).toHaveLength(1);
    expect(readReports(join(dir, 'none'))).toEqual([]);
  });
});
