import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chibiTtsModels } from '@withub-project/witcore/chibi/tts';
import type { ModelFile } from '@withub-project/witcore/speech';
import { speechFiles } from '../../src/workers/speech-models.ts';

export const root = resolve(import.meta.dirname, '../..');
/** モデルの置き場所（`pnpm models:fetch` が取る）。リポジトリには入れない。どの版かは witcore が決める。 */
export const modelDir = resolve(root, '.cache/models');
export const models: readonly ModelFile[] = [...speechFiles, ...chibiTtsModels];
export const localPath = (f: ModelFile): string => resolve(modelDir, f.path);

/** 手元にあって、witcore の決めた中身と同じなら読む。 */
export async function readVerified(f: ModelFile): Promise<Buffer | undefined> {
  if (!existsSync(localPath(f))) return undefined;
  const bytes = await readFile(localPath(f));
  return matches(f, bytes) ? bytes : undefined;
}

export const matches = (f: ModelFile, bytes: Uint8Array): boolean =>
  createHash('sha256').update(bytes).digest('hex') === f.sha256;
