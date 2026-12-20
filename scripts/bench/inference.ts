/**
 * 推理のベンチマーク（INF-04）。9・12・15人村の重いケースを tinybench で測る。
 *
 *   pnpm bench:inference                  測って eval/out/bench-inference.json に書き、基準値と比べる
 *   pnpm bench:inference --update-baseline 基準値（docs/perf/baseline.json）を書き換える
 *   pnpm bench:inference --no-compare      基準値と比べない（CI など別の機械）
 *
 * 失敗の条件: 予算（設計 6.4）を超えた、または基準値より20%以上遅い。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Bench } from 'tinybench';
import { infer } from '../../src/domain/inference/enumerate';
import { inferenceCases } from '../../src/domain/test-support/inference-cases';
import { benchmarkExtras, benchmarkRatios } from './inference-extras';

const args = new Set(process.argv.slice(2));
const BASELINE = 'docs/perf/baseline.json';
const OUT = 'eval/out/bench-inference.json';
const TOLERANCE = Number(process.env['BENCH_TOLERANCE'] ?? 1.2);

const bench = new Bench({ time: 400, warmupTime: 100 });
const budgets = new Map<string, number>();
for (const c of inferenceCases()) {
  budgets.set(c.name, c.budgetMs);
  bench.add(c.name, () => {
    infer(c.board, c.knowledge, c.regulation);
  });
}
for (const extra of benchmarkExtras()) {
  if (extra.budgetMs !== undefined) budgets.set(extra.name, extra.budgetMs);
  bench.add(extra.name, extra.fn);
}
await bench.run();

const results: Record<string, { meanMs: number; p99Ms: number; samples: number }> = {};
for (const task of bench.tasks) {
  const r = task.result;
  if (r.state !== 'completed') throw new Error(`${task.name}: ${r.state}`);
  results[task.name] = { meanMs: r.latency.mean, p99Ms: r.latency.p99, samples: r.latency.samplesCount };
}

const failures: string[] = [];
for (const [name, r] of Object.entries(results)) {
  const budget = budgets.get(name);
  if (budget !== undefined && r.meanMs > budget)
    failures.push(`${name}: ${r.meanMs.toFixed(2)}ms が予算 ${budget}ms を超えた`);
}

for (const r of benchmarkRatios()) {
  const num = results[r.numerator];
  const den = results[r.denominator];
  if (!num || !den) {
    failures.push(`比の項目がない: ${r.numerator} / ${r.denominator}`);
    continue;
  }
  const ratio = num.meanMs / den.meanMs;
  console.info(`${r.numerator} / ${r.denominator} = ${ratio.toFixed(3)}（上限 ${r.max}）`);
  if (ratio > r.max)
    failures.push(`${r.numerator} が ${r.denominator} の ${r.max} 倍を超えた（${ratio.toFixed(3)}）`);
}

const baseline: { inference?: Record<string, { meanMs: number }> } = existsSync(BASELINE)
  ? (JSON.parse(readFileSync(BASELINE, 'utf8')) as { inference?: Record<string, { meanMs: number }> })
  : {};
if (!args.has('--no-compare') && !args.has('--update-baseline'))
  for (const [name, r] of Object.entries(results)) {
    const base = baseline.inference?.[name];
    if (base && r.meanMs > base.meanMs * TOLERANCE && r.meanMs - base.meanMs > 0.05)
      failures.push(
        `${name}: ${r.meanMs.toFixed(2)}ms が基準値 ${base.meanMs.toFixed(2)}ms の${TOLERANCE}倍を超えた`,
      );
  }

console.table(
  Object.fromEntries(
    Object.entries(results).map(([name, r]) => [
      name,
      {
        平均ms: +r.meanMs.toFixed(3),
        p99ms: +r.p99Ms.toFixed(3),
        予算ms: budgets.get(name) ?? '-',
        基準ms: baseline.inference?.[name]?.meanMs.toFixed(3) ?? '-',
      },
    ]),
  ),
);

mkdirSync('eval/out', { recursive: true });
const report = {
  measuredAt: new Date().toISOString(),
  node: process.version,
  platform: process.platform,
  inference: results,
};
writeFileSync(OUT, JSON.stringify(report, null, 2) + '\n');
if (args.has('--update-baseline')) {
  writeFileSync(BASELINE, JSON.stringify({ ...baseline, ...report }, null, 2) + '\n');
  console.info(`基準値を ${BASELINE} に書いた`);
}

if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.info('予算内');
