import { PUBLIC_PAGES } from '../../src/app/site/pages';

/**
 * 配信ヘッダー（TV-03。設計 11.4、仕様 10、PLAN §3.4）。`vite preview` と開発サーバーに付け、本番の配信も同じにする（docs/hosting.md）。
 * - CSP: 通信先を自サイトに限る（モデルも自サイトから配る。ADR 0018）。例外は Google アナリティクスの送り先（ADR-0015）と
 *   お問い合わせの受付先（ADR 0033）だけ。どちらもスクリプトは読まない
 * - COOP/COEP: crossOriginIsolated にして SharedArrayBuffer（音声・推論の Worker）を使えるようにする
 * - Permissions-Policy: マイクは自サイトだけ
 */
export interface HeaderOptions {
  /** CSP を付けるか（開発サーバーは Vite の差し込むスクリプトがあるので付けない）。 */
  readonly csp?: boolean;
}

/** Google アナリティクスの送り先（src/app/shared/analytics.ts の ANALYTICS_ORIGIN と同じ）。 */
const ANALYTICS_ORIGIN = 'https://www.google-analytics.com';
/** お問い合わせの受付先（src/app/site/contact.ts の CONTACT_ORIGINS と同じ）。 */
const CONTACT_ORIGINS = 'https://script.google.com https://script.googleusercontent.com';

export function contentSecurityPolicy(): string {
  return [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "worker-src 'self' blob:",
    `connect-src 'self' ${ANALYTICS_ORIGIN} ${CONTACT_ORIGINS}`,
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
    ...(opts.csp === false ? {} : { 'Content-Security-Policy': contentSecurityPolicy() }),
  };
}

/**
 * Cloudflare Pages の `_headers`（REL-01。DEC-04）。すべての道にアプリと同じヘッダーを付ける。
 * Service Worker と配信データは更新を確かめられるよう、キャッシュの指定も付ける。
 * ページ（HTML）は `no-transform` で、Cloudflare に書き換えさせない（ゾーンの Web Analytics の自動設定が
 * 解析のスクリプトを差し込むのを止める。外部の解析のスクリプトは入れない約束。GAP-31・ADR-0015）。
 */
/** ページの キャッシュの指定（毎回確かめる。書き換えさせない）。 */
export const HTML_CACHE = 'public, max-age=0, must-revalidate, no-transform';

export function pagesHeadersFile(opts: HeaderOptions = {}): string {
  const block = (path: string, headers: Record<string, string>) =>
    [path, ...Object.entries(headers).map(([k, v]) => `  ${k}: ${v}`)].join('\n');
  return (
    [
      block('/*', securityHeaders(opts)),
      ...['/index.html', ...PUBLIC_PAGES.map((p) => p.path)].map((p) =>
        block(p, { 'Cache-Control': HTML_CACHE }),
      ),
      block('/sw.js', { 'Cache-Control': 'no-cache' }),
      block('/content/manifest.json', { 'Cache-Control': 'no-cache' }),
      block('/assets/*', { 'Cache-Control': 'public, max-age=31536000, immutable' }),
    ].join('\n\n') + '\n'
  );
}

/** `_headers` を読み、道ごとのヘッダーにする（テストで preview と比べる）。 */
export function parseHeadersFile(text: string): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  let current: Record<string, string> | undefined;
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    if (!line.startsWith(' ')) {
      current = {};
      out[line.trim()] = current;
      continue;
    }
    const i = line.indexOf(':');
    if (current && i > 0) current[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}

/** ビルドのときに dist/_headers を書くプラグイン（本番の配信先の設定）。 */
export function pagesHeadersPlugin(opts: HeaderOptions = {}) {
  return {
    name: 'village-log-pages-headers',
    apply: 'build' as const,
    generateBundle(this: { emitFile(f: { type: 'asset'; fileName: string; source: string }): void }) {
      this.emitFile({ type: 'asset', fileName: '_headers', source: pagesHeadersFile(opts) });
    },
  };
}

/**
 * vite preview の 304（再検証）にもヘッダーを付ける。preview.headers は 200 のときだけ付くため、
 * WebKit がキャッシュから Worker を読み直すと COEP で止まる（本番の Cloudflare は 304 にも付ける）。
 */
export function previewHeadersPlugin(opts: HeaderOptions = {}) {
  const headers = securityHeaders(opts);
  return {
    name: 'village-log-preview-headers',
    configurePreviewServer(server: {
      middlewares: {
        use(
          fn: (req: unknown, res: { setHeader(k: string, v: string): void }, next: () => void) => void,
        ): void;
      };
    }) {
      server.middlewares.use((_req, res, next) => {
        for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
        next();
      });
    },
  };
}
