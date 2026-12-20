/// <reference lib="webworker" />
import { exposeWorkerApi } from './client';

/** Worker の基盤を確かめるための Worker（WRK-01。診断ページと画面テストで使う）。 */
export const pingApi = {
  ping(text: string): string {
    return `pong:${text}`;
  },
  fail(message: string): string {
    throw new Error(message);
  },
  /** 渡された配列の合計（型付き配列の transfer を確かめる）。 */
  sum(values: Float64Array): number {
    let s = 0;
    for (const v of values) s += v;
    return s;
  },
  async slow(ms: number, value: number): Promise<number> {
    await new Promise((resolve) => setTimeout(resolve, ms));
    return value;
  },
  /** Worker 側で型付き配列を作って返す（Worker からの transfer）。 */
  range(n: number): Uint16Array {
    return Uint16Array.from({ length: n }, (_, i) => i);
  },
};

export type PingApi = typeof pingApi;

exposeWorkerApi(pingApi);
