import { describe, expect, it } from 'vitest';
import { adviceInput } from '../../test-support/advice';
import { P } from '../../test-support/builders';
import { adviceSituationCoverage, matchSituations } from './registry';
import { ADVICE_SERIES, seriesOf } from './types';

const situations = [{ id: 'C01' }, { id: 'C02' }, { id: 'F01' }, { id: 'W01' }];

describe('アドバイスの状況判定の仕組み（ADV-02）', () => {
  it('当てはまる状況を強い順に返す（null・0・未登録は外し、1を超えたら1にする）', () => {
    const input = adviceInput({ you: P.G });
    const judges = { C01: () => 0.4, C02: () => null, F01: () => 2, W01: () => 0 };
    expect(matchSituations(input, situations, judges)).toEqual([
      { situationId: 'F01', strength: 1 },
      { situationId: 'C01', strength: 0.4 },
    ]);
    expect(matchSituations(input, [{ id: 'X01' }], judges)).toEqual([]);
  });
  it('系統ごとに未登録を数える', () => {
    const rows = adviceSituationCoverage(situations, { C01: () => 1 });
    expect(rows.map((r) => r.series)).toEqual([...ADVICE_SERIES]);
    expect(rows.find((r) => r.series === 'C')).toEqual({
      series: 'C',
      total: 2,
      registered: 1,
      unregistered: ['C02'],
    });
    expect(rows.find((r) => r.series === 'V')).toEqual({
      series: 'V',
      total: 0,
      registered: 0,
      unregistered: [],
    });
    expect(seriesOf({ id: 'K03' })).toBe('K');
  });
  it('テスト用の入力は、あなたの視点（役職・知識・見立て・段階）を持つ', () => {
    const input = adviceInput({ you: P.A, day: 1 });
    expect(input.role).toBe('seer');
    expect(input.stages).toEqual(['firstDay', 'any']);
    expect(input.inference.players[P.A]).toBeDefined();
  });
});
