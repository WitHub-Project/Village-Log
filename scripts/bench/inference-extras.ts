import { applyFact } from '../../src/domain/board';
import { buildTable, evaluateTable, refreshTable } from '../../src/domain/inference/enumerate';
import { premisesOf } from '../../src/domain/inference/premises';
import { inferenceCases } from '../../src/domain/test-support/inference-cases';
import { factId, type Fact } from '../../src/domain/types';

/** ベンチマークに足す項目。 */
export interface ExtraBench {
  readonly name: string;
  readonly fn: () => void;
  readonly budgetMs?: number;
}

/** 2つの項目の時間の比の上限（INF-06: 増分更新は全体の計算の5分の1以下）。 */
export interface BenchRatio {
  readonly numerator: string;
  readonly denominator: string;
  readonly max: number;
}

const heavy = () => inferenceCases().find((c) => c.players === 15 && c.regulation.villagersNeverLie)!;

function incrementalPair(label: string, fact: Fact): ExtraBench[] {
  const c = heavy();
  const before = buildTable(premisesOf(c.board), c.regulation);
  const after = applyFact(c.board, factId('bench'), fact);
  const premises = premisesOf(after);
  return [
    {
      name: `15人村 全体の計算（${label}）`,
      fn: () => {
        evaluateTable(buildTable(premisesOf(after), c.regulation), c.knowledge);
      },
    },
    {
      name: `15人村 増分更新（${label}）`,
      fn: () => {
        evaluateTable(refreshTable(before, premises).table, c.knowledge);
      },
    },
  ];
}

export function benchmarkExtras(): ExtraBench[] {
  return [
    ...incrementalPair('襲撃1件', { kind: 'attack', day: 2, target: firstUncl() }),
    ...incrementalPair('占い結果1件', {
      kind: 'divine',
      day: 2,
      by: heavy().board.players[0]!,
      target: firstUncl(),
      result: 'white',
    }),
  ];
}

function firstUncl() {
  const c = heavy();
  return c.board.players.at(-1)!;
}

export function benchmarkRatios(): BenchRatio[] {
  return ['襲撃1件', '占い結果1件'].map((label) => ({
    numerator: `15人村 増分更新（${label}）`,
    denominator: `15人村 全体の計算（${label}）`,
    max: 0.2,
  }));
}
