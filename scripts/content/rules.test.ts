import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseContent } from '../../src/app/content/schema';
import { DEFAULT_LINE_WEIGHTS } from '../../src/domain/inference/lines';
import {
  SPEC_CONTRADICTIONS,
  SPEC_FEATURE_MULTIPLIERS,
  SPEC_HIDDEN_ROLE_WEIGHTS,
} from '../../src/domain/test-support/rules';
import { convertRules } from './rules';
import { RULES_SHEETS } from './seed/rules';
import { readWorkbook, type Workbook } from './xlsx';

const root = resolve(import.meta.dirname, '../..');

describe('推理とアドバイスの設定値（CNT-08）', () => {
  it('rules.xlsx から作り、仕様の初期値（テストの値）と一致する', async () => {
    const { content } = convertRules(await readWorkbook(resolve(root, 'content-src/rules.xlsx')));
    expect(parseContent('rules', content).ok).toBe(true);
    expect(content.contradictions).toEqual(SPEC_CONTRADICTIONS);
    for (const [id, f] of Object.entries(SPEC_FEATURE_MULTIPLIERS))
      expect(content.features[id as keyof typeof content.features].multiplier).toBe(f.multiplier);
    expect(content.lineWeights).toEqual(DEFAULT_LINE_WEIGHTS);
    expect(content.hiddenRoleWeights).toEqual(SPEC_HIDDEN_ROLE_WEIGHTS);
    expect(content.thresholds).toEqual({ autoConfirm: 0.9, classify: 0.5 });
    expect(content.displayStep).toBe(0.05);
    expect(content.adviceWeights).toEqual({ situation: 0.4, similarity: 0.3, pendingAction: 0.2, contradiction: 0.1, recentlyShown: -0.5 });
    expect(content.recentWindowMs).toBe(300_000);
    expect(content.draft).toBe(true);
  });
  it('知らない値・足りない項目・範囲外は止める', async () => {
    const real = await readWorkbook(resolve(root, 'content-src/rules.xlsx'));
    const patched = (sheet: string, edit: (rows: string[][]) => string[][]): Workbook => {
      const table = (name: string) => (name === sheet ? edit(real.table(name).map((r) => [...r])) : real.table(name));
      return {
        path: 'x.xlsx',
        sheetNames: () => real.sheetNames(),
        table,
        rows: (name) => {
          const [header, ...body] = table(name);
          return body.map((cells, i) => ({ row: i + 2, cells: Object.fromEntries(header!.map((h, j) => [h, cells[j] ?? ''])) }));
        },
      };
    };
    expect(() => convertRules(patched(RULES_SHEETS.contradictions, (t) => t.slice(0, -1)))).toThrow('ルールが足りない: C-10');
    expect(() => convertRules(patched(RULES_SHEETS.contradictions, (t) => [t[0]!, ['C-99', '確定', 'はい', '', 'x'], ...t.slice(1)]))).toThrow('知らないルール');
    expect(() => convertRules(patched(RULES_SHEETS.contradictions, (t) => [t[0]!, ['C-01', 'たぶん', 'はい', '', 'x'], ...t.slice(2)]))).toThrow('知らない種別');
    expect(() => convertRules(patched(RULES_SHEETS.features, (t) => [t[0]!, ['quiet', '', '-1', ''], ...t.slice(1)]))).toThrow('正の数');
    expect(() => convertRules(patched(RULES_SHEETS.values, (t) => t.filter((r) => r[0] !== '表示の刻み')))).toThrow('項目がない');
    expect(() => convertRules(patched(RULES_SHEETS.values, (t) => t.map((r) => (r[0] === '分類のしきい値' ? [r[0], '2', ''] : r))))).toThrow('範囲外');
  });
});
