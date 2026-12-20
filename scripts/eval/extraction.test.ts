import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cer, evaluateRow, factKey, readExtractionSet, score, type RowResult } from './extraction';

const SAMPLE = resolve(import.meta.dirname, '../../eval/datasets/sample.extraction.jsonl');

describe('発言の評価セット（EVAL-01）', () => {
  it('文字誤り率: 置換・挿入・削除を数え、空白と全角半角はそろえる', () => {
    expect(cer('タクさんに投票します', 'タクさんに投票します')).toBe(0);
    expect(cer('タクさんに投票します', 'たくさんに投票します')).toBeCloseTo(2 / 10);
    expect(cer('レンさん黒です', 'レンさん黒')).toBeCloseTo(2 / 7);
    expect(cer('ＣＯ します', 'CO します')).toBe(0);
    expect(cer('', '')).toBe(0);
    expect(cer('', 'あ')).toBe(1);
  });

  it('事実の鍵は種類と主な項目（日は比べない）', () => {
    expect(factKey({ kind: 'divine', day: 1, by: 'A', target: 'D', result: 'white' })).toBe(
      'kind=divine|by=A|target=D|result=white',
    );
    expect(factKey({ kind: 'relation', day: 2, from: 'C', to: 'F', type: 'suspect' })).toBe(
      'kind=relation|from=C|to=F|type=suspect',
    );
  });

  it('採点: 正解率・適合率・再現率・F1・CER・取り違え', () => {
    const rows: RowResult[] = [
      {
        id: '1',
        category: { expected: 'co', got: 'co' },
        target: {},
        facts: { expected: ['a', 'b'], got: ['a'] },
        cer: 0.1,
      },
      {
        id: '2',
        category: { expected: 'suspect', got: 'chat' },
        target: { expected: 'D' },
        facts: { expected: [], got: ['x'] },
      },
      {
        id: '3',
        category: { expected: 'agree', got: 'agree' },
        target: { expected: 'E', got: 'E' },
        facts: { expected: [], got: [] },
      },
    ];
    const s = score(rows);
    expect(s.categoryAccuracy).toBeCloseTo(2 / 3);
    expect(s.targetAccuracy).toBeCloseTo(1 / 2);
    expect(s.factPrecision).toBeCloseTo(1 / 2);
    expect(s.factRecall).toBeCloseTo(1 / 2);
    expect(s.factF1).toBeCloseTo(1 / 2);
    expect(s.meanCer).toBeCloseTo(0.1);
    expect(s.confusions).toEqual({ 'suspect → chat': 1 });
    expect(score([]).meanCer).toBeUndefined();
  });

  it('見本の評価セットを読み、規則の分類で採点できる', async () => {
    const rows = readExtractionSet(SAMPLE);
    expect(rows.length).toBeGreaterThanOrEqual(15);
    const results = await Promise.all(rows.map((r) => evaluateRow(r)));
    const s = score(results);
    expect(s.rows).toBe(rows.length);
    expect(s.factF1).toBeGreaterThan(0.8);
    expect(s.meanCer).toBeGreaterThan(0);
  });

  it('形式に合わない行は、行番号つきで拒む', () => {
    const dir = mkdtempSync(join(tmpdir(), 'eval-'));
    const path = join(dir, 'bad.extraction.jsonl');
    writeFileSync(
      path,
      '// コメント\n{"id":"x","transcript":"a","speaker":"Z","day":1,"expected":{"category":"chat","facts":[]}}\n',
    );
    expect(() => readExtractionSet(path)).toThrow(/bad\.extraction\.jsonl:2/);
  });
});
