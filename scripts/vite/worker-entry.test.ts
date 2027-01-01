import { describe, expect, it } from 'vitest';
import { entryImporters } from './worker-entry.ts';

const chunk = (fileName: string, isEntry: boolean, imports: string[], dynamicImports: string[] = []) => ({
  fileName,
  isEntry,
  imports,
  dynamicImports,
});

describe('entryImporters（UX-35）', () => {
  it('遅れて読む部品が入口を読み込んでいれば見つける', () => {
    expect(
      entryImporters([chunk('worker.js', true, [], ['engine.js']), chunk('engine.js', false, ['worker.js'])]),
    ).toEqual(['engine.js → worker.js']);
  });
  it('共通の部品を別のファイルに分けてあればよい', () => {
    expect(
      entryImporters([
        chunk('worker.js', true, ['shared.js'], ['engine.js']),
        chunk('engine.js', false, ['shared.js']),
        chunk('shared.js', false, []),
      ]),
    ).toEqual([]);
  });
});
