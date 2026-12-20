import { expect, test } from '@playwright/test';

test('brain Worker: 抽出・事実・推理と計測（WRK-02）', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/diagnostics/brain-worker.html');
  const out = page.locator('#results');
  await expect(out).toHaveAttribute('data-done', 'true', { timeout: 110_000 });
  const r = JSON.parse((await out.textContent()) ?? '{}') as Record<string, number | string>;
  console.info('brain Worker の計測', r);
  expect(r['error']).toBeUndefined();
  expect(r['facts']).toBeGreaterThan(r['inputs'] as number); // 発言ごとの talk に加えて CO・結果・関係
  // 仕様 10: 手入力から推理の更新まで0.3秒以内
  expect(r['maxTotalMs']).toBeLessThan(300);
  // 設計 5.1 の予算: 4 は130ms、5 は20ms、6 は300ms
  expect(r['medianUnderstandMs']).toBeLessThan(130);
  expect(r['medianRecordMs']).toBeLessThan(20);
  expect(r['medianInferMs']).toBeLessThan(300);
  // 続けて入れたときは最後の1回だけ推理する
  expect(r['burstComputed']).toBe(1);
});
