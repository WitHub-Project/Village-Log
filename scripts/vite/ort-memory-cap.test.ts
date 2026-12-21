import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { capMemory } from './ort-memory-cap.ts';

describe('ortMemoryCap（REAL-11）', () => {
  it('入っている版のメモリの上限を1GBにする', () => {
    const code = readFileSync('node_modules/onnxruntime-web/dist/ort.wasm.bundle.min.mjs', 'utf8');
    const out = capMemory(code)!;
    expect(out).toContain('maximum:16384,shared:!0');
    expect(out).not.toContain('maximum:65536');
  });
  it('書き方が変わったら気づける', () => {
    expect(capMemory('new WebAssembly.Memory({initial:1})')).toBeUndefined();
    expect(capMemory('ほかのコード')).toBe('ほかのコード');
  });
});
