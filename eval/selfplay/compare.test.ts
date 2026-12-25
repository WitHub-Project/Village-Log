import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compareTable, isClear, readReports } from './compare';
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
  counts: { games: 100, lines: 1000, repeatDay: 1000 * (1 - rate) },
  falseLines: [],
});

describe('毎夜の自動対戦の比較（OPS-02）', () => {
  it('性格ごとの話し方を、性格の順に並べる（CPU-18）', () => {
    const styled = (n: number) => ({
      ...summary('9人村', 0.5),
      counts: {
        'style:bold/Bold:free': 10,
        'style:bold/Bold:suspect': n,
        'style:calm/Mild:free': 10,
        'style:calm/Mild:suspect': 1,
      },
    });
    const t = compareTable([styled(2)], [styled(4)]);
    expect(t).toContain('| 性格ごとの話し方 | 穏やか Mild | 強気 Bold |');
    expect(t).toContain('| 疑う | 10.0%（10.0%） | 40.0%（20.0%） |');
    expect(t).toContain('| 反論を受け入れる | — | — |');
    expect(compareTable([], [summary('9人村', 0.5)])).not.toContain('性格ごとの話し方');
  });
  it('前回との差を表にする', () => {
    const t = compareTable([summary('9人村', 0.5)], [summary('9人村', 0.55), summary('12人村', 0.4)]);
    expect(t).toContain('| 9人村 | 中級 | 100 | 55.0% | +5.0 | 0 |');
    expect(t).toContain('| 12人村 | 中級 | 100 | 40.0% | — |');
    // 人数の少ない構成から並べる
    expect(t.indexOf('| 9人村')).toBeLessThan(t.indexOf('| 12人村'));
    expect(compareTable([], [summary('9人村', 0.5)])).toContain('初回');
  });
  it('偶然とは言いにくい差にだけ印を付ける', () => {
    expect(isClear(0.5, 1000, 0.52, 1000)).toBe(false);
    expect(isClear(0.5, 1000, 0.56, 1000)).toBe(true);
    expect(isClear(0.5, 0, 0.9, 1000)).toBe(false);
    expect(compareTable([summary('9人村', 0.3)], [summary('9人村', 0.6)])).toContain('+30.0＊');
    expect(compareTable([summary('9人村', 0.3)], [summary('9人村', 0.6)])).toContain('40.0%（-30.0＊）');
  });
  it('村と人狼の難易度を変えた対戦は、勝率の表にする', () => {
    const t = compareTable([], [{ ...summary('9人村', 0.7), wolves: 'easy' }]);
    expect(t).toContain('| 中級 | 70.0% | — | — |');
  });
  it('フォルダの結果を読む（なければ空）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'selfplay-'));
    writeFileSync(join(dir, 'a.json'), JSON.stringify({ summaries: [summary('9人村', 0.5)] }));
    writeFileSync(join(dir, 'note.txt'), 'x');
    expect(readReports(dir)).toHaveLength(1);
    expect(readReports(join(dir, 'none'))).toEqual([]);
  });
});
