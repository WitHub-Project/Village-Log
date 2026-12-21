import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy, pagesHeadersFile, parseHeadersFile, securityHeaders } from './headers';

describe('配信ヘッダー（TV-03・REL-01）', () => {
  it('CSP は自サイトとモデルの配信元だけに通信を許し、外部のスクリプトを読まない', () => {
    const csp = contentSecurityPolicy('https://models.example.com');
    expect(csp).toContain("connect-src 'self' https://models.example.com");
    expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toMatch(/https?:\/\/(?!models\.example\.com)/);
    expect(contentSecurityPolicy()).toContain("connect-src 'self';");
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
