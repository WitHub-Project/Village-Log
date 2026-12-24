import { describe, expect, it } from 'vitest';
import { ANALYTICS_ORIGIN } from '../../src/app/shared/analytics';
import { CONTACT_ORIGINS } from '../../src/app/site/contact';
import { PUBLIC_PAGES } from '../../src/app/site/pages';
import { contentSecurityPolicy, pagesHeadersFile, parseHeadersFile, securityHeaders } from './headers';

describe('配信ヘッダー（TV-03・REL-01）', () => {
  it('CSP は自サイトと Google アナリティクスとお問い合わせの受付先だけに通信を許し、外部のスクリプトを読まない', () => {
    const csp = contentSecurityPolicy();
    const outside = [ANALYTICS_ORIGIN, ...CONTACT_ORIGINS];
    expect(csp).toContain(`connect-src 'self' ${outside.join(' ')};`);
    expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval';");
    expect(csp).toContain("object-src 'none'");
    expect(csp.match(/https?:\/\/[^ ;]+/g)).toEqual(outside);
  });

  it('開発サーバーは CSP なし、それ以外は同じ', () => {
    expect(securityHeaders({ csp: false })['Content-Security-Policy']).toBeUndefined();
    expect(securityHeaders()['Cross-Origin-Embedder-Policy']).toBe('require-corp');
  });

  it('Cloudflare Pages の _headers は preview と同じヘッダーを全部の道に付ける', () => {
    const file = pagesHeadersFile();
    const parsed = parseHeadersFile(file);
    expect(parsed['/*']).toEqual(securityHeaders());
    expect(parsed['/sw.js']).toEqual({ 'Cache-Control': 'no-cache' });
    // ページは Cloudflare に書き換えさせない（解析のスクリプトを差し込ませない）
    for (const path of ['/index.html', ...PUBLIC_PAGES.map((p) => p.path)])
      expect(parsed[path]?.['Cache-Control'], path).toContain('no-transform');
    expect(parsed['/assets/*']?.['Cache-Control']).toContain('immutable');
  });
});
