import { expect, test } from '@playwright/test';

test('cpu Worker: メインスレッドと同じ進行・先読みと破棄・時間（WRK-03）', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/diagnostics/cpu-worker.html');
  const out = page.locator('#results');
  await expect(out).toHaveAttribute('data-done', 'true', { timeout: 110_000 });
  const r = JSON.parse((await out.textContent()) ?? '{}') as Record<string, number | boolean | string>;
  console.info('cpu Worker の計測', r);
  expect(r['error']).toBeUndefined();
  expect(r['sameLog']).toBe(true);
  expect(r['ended']).toBe(true);
  expect(r['utterances']).toBe(r['localUtterances']);
  expect(r['prefetchUsed']).toBeGreaterThan(0);
  expect(r['prefetchUsed']).toBeLessThan(r['lines'] as number);
  // 仕様 10: CPU の発言は0.5秒以内（仕様は1ラウンドの時間）、夜の行動は1秒以内（12人村・上級）
  expect(r['maxLineMs']).toBeLessThan(500);
  expect(r['maxNightMs']).toBeLessThan(1000);
});
