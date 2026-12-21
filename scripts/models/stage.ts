/**
 * 本番に置く形を .stage に作る（ADR 0018）。`wrangler deploy`・`wrangler dev` が wrangler.jsonc の build.command で呼ぶ。
 * モデルを取り、音声入力ありでビルドし、dist とモデルを写す。25 MiB 以上のものは分けて置き、一覧を書く。
 *
 *   pnpm build:site
 */
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { modelKey } from '../../src/workers/model-cache.ts';
import { ASSET_LIMIT, partName, partRanges, SPLIT_INDEX_PATH, type SplitEntry } from '../../worker/split.ts';
import { localPath, models, root } from './files.ts';

const env = { ...process.env, VITE_SPEECH_MODELS: '1' };
execSync('pnpm models:fetch', { cwd: root, stdio: 'inherit' });
execSync('pnpm build', { cwd: root, stdio: 'inherit', env });

const dist = resolve(root, 'dist');
const out = resolve(root, '.stage');
rmSync(out, { recursive: true, force: true });

const index: Record<string, SplitEntry> = {};
function place(file: string, path: string): void {
  const dest = join(out, path);
  mkdirSync(dirname(dest), { recursive: true });
  const { size } = statSync(file);
  if (size < ASSET_LIMIT) return cpSync(file, dest);
  const bytes = readFileSync(file);
  const parts = partRanges(size).map(([start, end], i) => {
    writeFileSync(partName(dest, i), bytes.subarray(start, end));
    return partName(path, i);
  });
  index[path] = { size, parts };
  console.info(`分けて置く: ${path}（${(size / 1e6).toFixed(1)}MB → ${parts.length} 個）`);
}

for (const d of readdirSync(dist, { recursive: true, withFileTypes: true })) {
  // ソースマップは今までどおり置く
  if (!d.isFile()) continue;
  const file = join(d.parentPath, d.name);
  place(file, `/${relative(dist, file).split(sep).join('/')}`);
}
for (const f of models) place(localPath(f), modelKey(f));
writeFileSync(join(out, SPLIT_INDEX_PATH), JSON.stringify(index, null, 2) + '\n');
console.info('.stage に置いた');
