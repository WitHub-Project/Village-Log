import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** 入っている共通ライブラリ witcore の版。 */
export function witcoreVersion(): string {
  const file = resolve(import.meta.dirname, '../../node_modules/@withub-project/witcore/package.json');
  return (JSON.parse(readFileSync(file, 'utf8')) as { version: string }).version;
}
