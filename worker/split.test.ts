import { describe, expect, it } from 'vitest';
import { ASSET_LIMIT, partName, partRanges, pipeParts } from './split';

describe('モデルを分けて置く（ADR 0018）', () => {
  it('上限より小さく、すき間なく分ける', () => {
    const size = 154_670_139; // 音声認識の encoder
    const ranges = partRanges(size);
    expect(ranges[0]![0]).toBe(0);
    expect(ranges.at(-1)![1]).toBe(size);
    ranges.slice(1).forEach(([s], i) => expect(s).toBe(ranges[i]![1]));
    for (const [s, e] of ranges) expect(e - s).toBeLessThan(ASSET_LIMIT);
  });
  it('割り切れるときに空の部分を作らず、正しくない大きさを断る', () => {
    expect(partRanges(10, 5)).toEqual([
      [0, 5],
      [5, 10],
    ]);
    expect(() => partRanges(-1)).toThrow();
    expect(() => partRanges(10, 0)).toThrow();
  });

  const whole = Uint8Array.from({ length: 23 }, (_, i) => i);
  const ranges = partRanges(whole.length, 10);
  const parts = ranges.map((_, i) => partName('/m.bin', i));
  const store = new Map(ranges.map(([s, e], i) => [parts[i]!, whole.slice(s, e)]));
  const fetchPart = (p: string) =>
    Promise.resolve(store.has(p) ? new Response(store.get(p)) : new Response(null, { status: 404 }));
  const collect = async (r: ReadableStream<Uint8Array>) =>
    new Uint8Array(await new Response(r).arrayBuffer());

  it('順につなぐと元と同じになる', async () => {
    expect(parts[2]).toBe('/m.bin.part-002');
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    const [got] = await Promise.all([collect(readable), pipeParts({ size: 23, parts }, fetchPart, writable)]);
    expect(got).toEqual(whole);
  });
  it('1つでも取れなければ途中で切る', async () => {
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    const missing = { size: 23, parts: [parts[0]!, '/m.bin.part-999'] };
    const r = await Promise.allSettled([collect(readable), pipeParts(missing, fetchPart, writable)]);
    expect(r.map((x) => x.status)).toEqual(['rejected', 'rejected']);
  });
});
