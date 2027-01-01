import { expect, test } from '@playwright/test';

test('speech Worker: 台本のエンジンで、補正語・省メモリ・確定・バッファの破棄・画面を閉じたら終了（REAL-02）', async ({
  page,
}) => {
  await page.goto('/diagnostics/speech-worker.html');
  const out = page.locator('#results');
  await expect(out).toHaveAttribute('data-done', 'true', { timeout: 30_000 });
  const r = JSON.parse((await out.textContent()) ?? '{}') as {
    loadingFirst: string;
    ready: { kind: string; info: { mode: string; modelVersion: string; hints: number } };
    first: { final: { text: string } | null; segments: { text: string }[]; bufferCleared: boolean };
    second: { final: null; segments: unknown[]; bufferCleared: boolean };
    closed: string;
    afterClose: string;
  };
  expect(r.loadingFirst).toBe('loading');
  expect(r.ready.kind).toBe('ready');
  expect(r.ready.info.mode).toBe('native-local'); // 省メモリの端末は端末内認識
  expect(r.ready.info.hints).toBe(8 + 12); // 名前2・読み2（「さん」付きも）・役職などの語12
  expect(r.first.final?.text).toBe('占い師COします');
  expect(r.first.segments.map((s) => s.text)).toEqual(['占い師', 'COします']);
  expect(r.first.bufferCleared).toBe(true);
  expect(r.second).toEqual({ final: null, segments: [], bufferCleared: true });
  expect(r.closed).toBe('closed');
  expect(r.afterClose).toContain('使えない');
});
