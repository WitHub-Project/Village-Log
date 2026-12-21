/**
 * 配信ヘッダー（TV-03。設計 11.4、仕様 10、PLAN §3.4）。`vite preview` と開発サーバーに付け、本番の配信も同じにする（docs/hosting.md）。
 * - CSP: 通信先を自サイトとモデルの配信元に限る。外部の解析ツールは入れない
 * - COOP/COEP: crossOriginIsolated にして SharedArrayBuffer（音声・推論の Worker）を使えるようにする
 * - Permissions-Policy: マイクは自サイトだけ
 */
export interface HeaderOptions {
  /** モデルの配信元（例: https://models.example.com）。なければ自サイトだけ。 */
  readonly modelOrigin?: string;
  /** CSP を付けるか（開発サーバーは Vite の差し込むスクリプトがあるので付けない）。 */
  readonly csp?: boolean;
}

export function contentSecurityPolicy(modelOrigin?: string): string {
  const connect = ["'self'", ...(modelOrigin ? [modelOrigin] : [])].join(' ');
  return [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "worker-src 'self' blob:",
    `connect-src ${connect}`,
    "img-src 'self' data: blob:",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "media-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export function securityHeaders(opts: HeaderOptions = {}): Record<string, string> {
  return {
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    ...(opts.csp === false ? {} : { 'Content-Security-Policy': contentSecurityPolicy(opts.modelOrigin) }),
  };
}
