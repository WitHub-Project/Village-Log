import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

interface Report {
  kind: string;
  device: {
    hardwareConcurrency: number;
    crossOriginIsolated: boolean;
    sharedArrayBuffer: boolean;
    userAgent: string;
  };
  enumeration: { name: string; medianMs: number; maxMs: number; budgetMs: number; runs: number }[];
  embedding: { model: string; msPerText: number; texts: number };
}

test('実機の計測ページ: 列挙・埋め込み・端末の情報を出し、JSON を書き出す（TV-02）', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/bench.html');
  const out = page.locator('#results');
  await expect(out).toHaveAttribute('data-done', 'true', { timeout: 110_000 });
  const r = JSON.parse((await out.textContent()) ?? '{}') as Report;
  console.info(
    '計測',
    JSON.stringify({ enumeration: r.enumeration.map((c) => [c.name, c.medianMs]), embedding: r.embedding }),
  );
  expect(r.kind).toBe('village-log-bench');
  expect(r.enumeration.map((c) => c.name.slice(0, 4))).toEqual(['9人村（', '12人村', '15人村', '15人村']);
  for (const c of r.enumeration) {
    expect(c.medianMs).toBeGreaterThan(0);
    expect(c.maxMs).toBeGreaterThanOrEqual(c.medianMs);
  }
  expect(r.embedding.msPerText).toBeGreaterThan(0);
  expect(r.device.hardwareConcurrency).toBeGreaterThan(0);
  expect(r.device.crossOriginIsolated).toBe(true);
  expect(r.device.sharedArrayBuffer).toBe(true);
  await expect(page.locator('#table tr')).toHaveCount(1 + r.enumeration.length + 1);

  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#export').click()]);
  expect(download.suggestedFilename()).toMatch(/^village-log-bench-.*\.json$/);
  const saved = JSON.parse(readFileSync(await download.path(), 'utf8')) as Report;
  expect(saved.enumeration).toEqual(r.enumeration);
});
