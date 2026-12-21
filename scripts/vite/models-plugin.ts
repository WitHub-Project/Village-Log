import { createReadStream, existsSync } from 'node:fs';
import type { Plugin } from 'vite';
import { modelKey } from '../../src/workers/model-cache.ts';
import { localPath, models } from '../models/files.ts';

/** `pnpm models:fetch` で取ってあるか。 */
export const modelsFetched = (): boolean => models.every((f) => existsSync(localPath(f)));

/** 開発サーバーで、取ってあるモデルを本番と同じ道で返す（実機の確認にも使う。ADR 0018）。 */
export function modelsPlugin(): Plugin {
  const byPath = new Map(models.map((f) => [modelKey(f), f]));
  return {
    name: 'village-log-models',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const f = byPath.get(req.url ?? '');
        if (!f || !existsSync(localPath(f))) return next();
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Length', f.size);
        createReadStream(localPath(f)).pipe(res);
      });
    },
  };
}
