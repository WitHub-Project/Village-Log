import { createWorkerClient, isStale, latestOnly, transfer } from '@workers/client';
import type { PingApi } from '@workers/ping.worker';

/** Worker の基盤の確認（WRK-01。tests/e2e/worker-ping.spec.ts が読む）。 */
async function run() {
  const results: Record<string, unknown> = {};
  const client = createWorkerClient<PingApi>(
    () => new Worker(new URL('../workers/ping.worker.ts', import.meta.url), { type: 'module' }),
  );
  results['ping'] = await client.api.ping('村');
  try {
    await client.api.fail('わざと失敗');
    results['error'] = 'no error';
  } catch (e) {
    results['error'] = e instanceof Error ? e.message : String(e);
  }
  const values = Float64Array.from([1, 2, 3.5]);
  results['sum'] = await client.api.sum(transfer(values, [values.buffer]));
  results['transferredByteLength'] = values.byteLength;
  const range = await client.api.range(5);
  results['range'] = [...range];
  const slow = latestOnly((ms: number, v: number) => client.api.slow(ms, v));
  const [first, second] = await Promise.allSettled([slow(80, 1), slow(10, 2)]);
  results['firstStale'] = first.status === 'rejected' && isStale(first.reason);
  results['second'] = second.status === 'fulfilled' ? second.value : null;
  client.terminate();
  results['terminated'] = client.terminated;
  return results;
}

const out = document.getElementById('results')!;
run().then(
  (r) => {
    out.textContent = JSON.stringify(r, null, 2);
    out.dataset['done'] = 'true';
  },
  (e: unknown) => {
    out.textContent = `失敗: ${String(e)}`;
    out.dataset['done'] = 'error';
  },
);
