import { cpSync, existsSync, readFileSync, statSync } from 'node:fs';
import { join, normalize, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';

/**
 * 配信データ（content/*.json）を、開発サーバーでは /content/ で配り、ビルドでは dist/content/ に写す（CNT-02）。
 * content/ の外のファイルは配らない。
 */
export function contentPlugin(contentDir: string): Plugin {
  const base = resolve(contentDir);
  let outDir = 'dist';
  return {
    name: 'village-log-content',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use('/content', (req, res, next) => {
        const rel = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/');
        const file = normalize(join(base, rel));
        if (
          !file.startsWith(base + sep) ||
          !file.endsWith('.json') ||
          !existsSync(file) ||
          !statSync(file).isFile()
        ) {
          next();
          return;
        }
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(readFileSync(file));
      });
    },
    writeBundle() {
      cpSync(base, join(outDir, 'content'), {
        recursive: true,
        filter: (src) => statSync(src).isDirectory() || src.endsWith('.json'),
      });
    },
  };
}
