/** ベンチマークに足す項目（INF-06 の増分更新などをここに足す）。 */
export interface ExtraBench {
  readonly name: string;
  readonly fn: () => void;
  readonly budgetMs?: number;
}

export function benchmarkExtras(): ExtraBench[] {
  return [];
}
