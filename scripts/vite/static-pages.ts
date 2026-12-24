import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * ファイルを書き終えたあと、Service Worker の一覧を作る前（closeBundle の前）に、本文入りのページを作る（UX-24）。
 * 文はアプリのコードから読むので、別名（@app など）を解決できる tsx で別に動かす。
 */
export function staticPagesPlugin() {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  let outDir = '';
  return {
    name: 'village-log-static-pages',
    apply: 'build' as const,
    configResolved(config: { readonly root: string; readonly build: { readonly outDir: string } }) {
      outDir = resolve(config.root, config.build.outDir);
    },
    writeBundle: {
      order: 'post' as const,
      sequential: true,
      handler() {
        execFileSync(process.execPath, ['--import', 'tsx', 'scripts/site/prerender.ts', outDir], {
          cwd: root,
          stdio: 'inherit',
        });
      },
    },
  };
}
