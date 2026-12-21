import type { Plugin } from 'vite';

/**
 * onnxruntime-web の WASM が確保するメモリの上限を下げる（REAL-11。寄り添いノートと同じ対策）。
 * 同梱版は共有メモリの上限を 4GB（65536 ページ）にしている。iPhone・iPad の Safari は上限の分を先に
 * 確保しようとして「RangeError: Out of memory」で失敗するため、1GB にする。
 */
export const ORT_MAX_PAGES = 16384;
export const ORT_MEMORY = 'new WebAssembly.Memory({initial:256,maximum:65536,shared:!0})';

export function capMemory(code: string): string | undefined {
  if (!code.includes('new WebAssembly.Memory(')) return code;
  if (!code.includes(ORT_MEMORY)) return undefined;
  return code.split(ORT_MEMORY).join(ORT_MEMORY.replace('65536', String(ORT_MAX_PAGES)));
}

export function ortMemoryCap(): Plugin {
  return {
    name: 'village-log-ort-memory-cap',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('onnxruntime-web')) return null;
      const out = capMemory(code);
      if (out === undefined)
        this.error(`onnxruntime-web のメモリの確保の書き方が変わった（${id}）。ort-memory-cap.ts を直す`);
      return out === code ? null : { code: out, map: null };
    },
  };
}
