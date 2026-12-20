import { expect, test } from '@playwright/test';

test('Worker の基盤: 呼び出し・例外・transfer・取り消し・終了', async ({ page }) => {
  await page.goto('/diagnostics/worker-ping.html');
  const out = page.locator('#results');
  await expect(out).toHaveAttribute('data-done', 'true');
  const r = JSON.parse((await out.textContent()) ?? '{}') as Record<string, unknown>;
  expect(r).toEqual({
    ping: 'pong:村',
    error: 'わざと失敗',
    sum: 6.5,
    transferredByteLength: 0,
    range: [0, 1, 2, 3, 4],
    firstStale: true,
    second: 2,
    terminated: true,
  });
});
