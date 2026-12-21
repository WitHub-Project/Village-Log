import { describe, expect, it } from 'vitest';
import { ANALYTICS_ORIGIN } from '../../src/app/shared/analytics';
import { contentSecurityPolicy, pagesHeadersFile, parseHeadersFile, securityHeaders } from './headers';

describe('配信ヘッダー（TV-03・REL-01）', () => {
  it('CSP は自サイト・モデルの配信元・Google アナリティクスだけに通信を許し、外部のスクリプトを読まない', () => {
    const csp = contentSecurityPolicy('https://models.example.com');
    expect(csp).toContain("connect-src 'self' https://models.example.com");
    expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval';");
    expect(csp).toContain("object-src 'none'");
    expect(csp.match(/https?:\/\/[^ ;]+/g)).toEqual([
      'https://models.example.com',
      'https://www.google-analytics.com',
    ]);
    expect(contentSecurityPolicy()).toContain(`connect-src 'self' ${ANALYTICS_ORIGIN};`);
  });

  it('開発サーバーは CSP なし、それ以外は同じ', () => {
    expect(securityHeaders({ csp: false })['Content-Security-Policy']).toBeUndefined();
    expect(securityHeaders()['Cross-Origin-Embedder-Policy']).toBe('require-corp');
  });

  it('Cloudflare Pages の _headers は preview と同じヘッダーを全部の道に付ける', () => {
    const file = pagesHeadersFile({ modelOrigin: 'https://models.example.com' });
    const parsed = parseHeadersFile(file);
    expect(parsed['/*']).toEqual(securityHeaders({ modelOrigin: 'https://models.example.com' }));
    expect(parsed['/sw.js']).toEqual({ 'Cache-Control': 'no-cache' });
    // ページは Cloudflare に書き換えさせない（解析のスクリプトを差し込ませない）
    expect(parsed['/']?.['Cache-Control']).toContain('no-transform');
    expect(parsed['/index.html']?.['Cache-Control']).toContain('no-transform');
    expect(parsed['/assets/*']?.['Cache-Control']).toContain('immutable');
  });
});
