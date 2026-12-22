/** オフラインの読み込みの解決（register.mjs から使う）。 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = import.meta.dirname;
const ROOT = resolvePath(HERE, '../..');
const WITCORE = '@withub-project/witcore';

/** @param {string} path */
function sourceFile(path) {
  return [path, `${path}.ts`, `${path}/index.ts`].find((c) => existsSync(c) && statSync(c).isFile());
}

/** @param {string} path */
function local(path) {
  const url = pathToFileURL(path).href;
  // アプリ（Vite）と同じく、JSON を属性なしで読めるようにする
  return path.endsWith('.json')
    ? { url, shortCircuit: true, format: 'json', importAttributes: { type: 'json' } }
    : { url, shortCircuit: true };
}

/** リポジトリに同梱した witcore（vendor/*.tgz）を一時フォルダに開く。 */
function witcoreDir() {
  const tgz = readdirSync(join(ROOT, 'vendor')).find((f) => f.includes('witcore') && f.endsWith('.tgz'));
  if (!tgz) throw new Error('vendor に witcore がない');
  const dir = join(tmpdir(), 'village-log-offline', tgz.replace(/\.tgz$/, ''));
  if (!existsSync(join(dir, 'package/package.json'))) {
    mkdirSync(dir, { recursive: true });
    execFileSync('tar', ['-xzf', join(ROOT, 'vendor', tgz), '-C', dir]);
  }
  return join(dir, 'package');
}

/**
 * @param {string} specifier
 * @param {{ parentURL?: string }} context
 * @param {(specifier: string, context: object) => unknown} next
 */
export async function resolve(specifier, context, next) {
  if (specifier.startsWith('pure-rand/')) return local(join(HERE, 'xoroshiro.ts'));
  if (specifier === 'vitest') return local(join(HERE, 'vitest.mjs'));
  if (specifier.startsWith(WITCORE)) {
    const sub = specifier.slice(WITCORE.length + 1);
    return local(join(witcoreDir(), sub === 'package.json' ? sub : join('dist', sub, 'index.js')));
  }
  const alias = /^@(domain|app|storage|workers|ui)\/(.*)$/.exec(specifier);
  const path = alias
    ? join(ROOT, 'src', alias[1] ?? '', alias[2] ?? '')
    : specifier.startsWith('/')
      ? specifier
      : specifier.startsWith('.') && context.parentURL?.startsWith('file:')
        ? resolvePath(dirname(fileURLToPath(context.parentURL)), specifier)
        : undefined;
  const found = path && sourceFile(path);
  return found ? local(found) : next(specifier, context);
}
