/// <reference lib="webworker" />
import { infer } from '@domain/inference/enumerate';
import { FakeEmbedder } from '@domain/ports/fakes';
import { inferenceCases } from '@domain/test-support/inference-cases';
import { exposeWorkerApi } from './client';

/**
 * 実機の計測（TV-02。本番に含めない bench.html だけが使う）。Worker 上で推理の列挙と埋め込みの時間を測る。
 */
export interface CaseTiming {
  readonly name: string;
  readonly budgetMs: number;
  readonly runs: number;
  readonly medianMs: number;
  readonly maxMs: number;
}

const median = (xs: readonly number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;

export const benchApi = {
  /** 9・12・15人村の重いケースの列挙（1回目は除いて runs 回）。 */
  enumerate(runs = 5): CaseTiming[] {
    return inferenceCases().map((c) => {
      infer(c.board, c.knowledge, c.regulation);
      const times: number[] = [];
      for (let i = 0; i < runs; i++) {
        const t0 = performance.now();
        infer(c.board, c.knowledge, c.regulation);
        times.push(performance.now() - t0);
      }
      return { name: c.name, budgetMs: c.budgetMs, runs, medianMs: median(times), maxMs: Math.max(...times) };
    });
  },
  /** 埋め込みの速さ（いまはフェイク。TV-05 の後は witcore の本物）。1文あたりのミリ秒。 */
  async embed(
    texts = 64,
  ): Promise<{ readonly model: string; readonly texts: number; readonly msPerText: number }> {
    const e = new FakeEmbedder();
    const init = await e.init({ tier: 'light' });
    const batch = Array.from(
      { length: texts },
      (_, i) => `占い師のCOは${i}人目です。タクさんが怪しいと思います`,
    );
    const t0 = performance.now();
    await e.embed(batch);
    return { model: init.modelVersion, texts, msPerText: (performance.now() - t0) / texts };
  },
};

export type BenchApi = typeof benchApi;

exposeWorkerApi(benchApi);
