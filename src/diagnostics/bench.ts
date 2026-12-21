import { createWorkerClient } from '@workers/client';
import type { BenchApi } from '@workers/bench.worker';

/** 実機の計測ページ（TV-02。tests/e2e/bench-page.spec.ts が読む。`pnpm dev:https` で実機から開く）。 */
interface DeviceInfo {
  readonly userAgent: string;
  readonly deviceMemory?: number;
  readonly hardwareConcurrency: number;
  readonly crossOriginIsolated: boolean;
  readonly sharedArrayBuffer: boolean;
}

function device(): DeviceInfo {
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    userAgent: nav.userAgent,
    ...(nav.deviceMemory !== undefined ? { deviceMemory: nav.deviceMemory } : {}),
    hardwareConcurrency: nav.hardwareConcurrency,
    crossOriginIsolated: globalThis.crossOriginIsolated,
    sharedArrayBuffer: typeof SharedArrayBuffer === 'function',
  };
}

function row(cells: readonly (string | number)[], header = false): HTMLTableRowElement {
  const tr = document.createElement('tr');
  for (const c of cells) {
    const td = document.createElement(header ? 'th' : 'td');
    td.textContent = typeof c === 'number' ? c.toFixed(1) : c;
    tr.append(td);
  }
  return tr;
}

async function run() {
  const client = createWorkerClient<BenchApi>(
    () => new Worker(new URL('../workers/bench.worker.ts', import.meta.url), { type: 'module' }),
  );
  const startedAt = new Date().toISOString();
  const enumeration = await client.api.enumerate(5);
  const embedding = await client.api.embed(64);
  client.terminate();
  const report = {
    kind: 'village-log-bench',
    version: 1,
    startedAt,
    device: device(),
    enumeration,
    embedding,
  };

  const table = document.querySelector('#table')!;
  table.append(row(['ケース', '中央値 ms', '最大 ms', '予算 ms'], true));
  for (const c of enumeration) table.append(row([c.name, c.medianMs, c.maxMs, c.budgetMs]));
  table.append(row([`埋め込み（${embedding.model}）1文`, embedding.msPerText, '', '']));

  const button = document.querySelector<HTMLButtonElement>('#export')!;
  button.disabled = false;
  button.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `village-log-bench-${startedAt.replace(/[:.]/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
  return report;
}

const out = document.querySelector('#results')!;
run().then(
  (r) => {
    out.textContent = JSON.stringify(r, null, 2);
    out.setAttribute('data-done', 'true');
  },
  (e: unknown) => {
    out.textContent = JSON.stringify({ error: e instanceof Error ? e.message : String(e) });
    out.setAttribute('data-done', 'error');
  },
);
