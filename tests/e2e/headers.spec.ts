import { expect, test } from '@playwright/test';
import { securityHeaders } from '../../scripts/vite/headers';

/** 配信済みの URL に対して走らせているか（REL-05。診断のページは本番にない）。 */
const REMOTE = Boolean(process.env['E2E_BASE_URL']);

/** 配信ヘッダー（TV-03）。crossOriginIsolated・CSP 違反なし・SharedArrayBuffer。 */
const PAGES = REMOTE ? ['/'] : ['/', '/diagnostics/worker-ping.html', '/diagnostics/brain-worker.html'];

for (const path of PAGES)
  test(`配信ヘッダー: ${path}`, async ({ page }) => {
    const violations: string[] = [];
    page.on('console', (m) => {
      if (/Content Security Policy|Content-Security-Policy|CSP/i.test(m.text())) violations.push(m.text());
    });
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (e) => {
        (window as unknown as { __csp: string[] }).__csp ??= [];
        (window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective} ${e.blockedURI}`);
      });
    });
    const res = await page.goto(path);
    const h = res!.headers();
    expect(h['content-security-policy']).toContain("default-src 'self'");
    expect(h['content-security-policy']).toContain("worker-src 'self' blob:");
    expect(h['cross-origin-opener-policy']).toBe('same-origin');
    expect(h['cross-origin-embedder-policy']).toBe('require-corp');
    expect(h['permissions-policy']).toContain('microphone=(self)');

    if (path !== '/') await expect(page.locator('#results')).not.toHaveText('実行中…', { timeout: 30_000 });
    else await page.waitForLoadState('networkidle');

    const state = await page.evaluate(() => ({
      isolated: crossOriginIsolated,
      sab: typeof SharedArrayBuffer === 'function' && new SharedArrayBuffer(8).byteLength === 8,
      csp: (window as unknown as { __csp?: string[] }).__csp ?? [],
    }));
    expect(state.isolated).toBe(true);
    expect(state.sab).toBe(true);
    expect(state.csp).toEqual([]);
    expect(violations).toEqual([]);
  });

test('本番の _headers は preview のヘッダーと同じ（REL-01）', async ({ page, request }) => {
  const res = await page.goto('/');
  // 配信先では _headers は配られないので、同じ元（securityHeaders）と比べる
  const want = REMOTE
    ? Object.fromEntries(Object.entries(securityHeaders()).map(([k, v]) => [k.toLowerCase(), v]))
    : Object.fromEntries(
        (await (await request.get('/_headers')).text())
          .split('\n\n')[0]!
          .split('\n')
          .slice(1)
          .map((l) => {
            const i = l.indexOf(':');
            return [l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim()];
          }),
      );
  const got = res!.headers();
  for (const [k, v] of Object.entries(want)) expect(got[k], k).toBe(v);
});

test('外への通信は CSP で止まる', async ({ page }) => {
  await page.goto('/');
  const blocked = await page.evaluate(async () => {
    try {
      await fetch('https://example.com/analytics');
      return false;
    } catch {
      return true;
    }
  });
  expect(blocked).toBe(true);
});
