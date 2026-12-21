import { createHash } from 'node:crypto';
import type { ModelFile } from '@withub-project/witcore/speech';
import { describe, expect, it } from 'vitest';
import { ModelStore } from './model-store';

const file = (path: string, body: string): ModelFile => ({
  id: path,
  path,
  url: '',
  size: body.length,
  sha256: createHash('sha256').update(body).digest('hex'),
  license: 'MIT',
});
const A = file('asr/a.onnx', 'aaaa');
const B = file('vad/b.onnx', 'bb');

function setup(bodies: Record<string, string | number>) {
  const saved = new Map<string, Uint8Array>();
  const calls: string[] = [];
  const cache = {
    match: (u: string) => Promise.resolve(saved.has(u) ? new Response(saved.get(u) as BodyInit) : undefined),
    put: async (u: string, r: Response) => void saved.set(u, new Uint8Array(await r.arrayBuffer())),
    delete: (u: string | Request) => Promise.resolve(saved.delete(typeof u === 'string' ? u : u.url)),
    keys: () => Promise.resolve([...saved.keys()].map((url) => ({ url }))),
  };
  const store = new ModelStore('https://app.test', [A, B], {
    caches: { open: () => Promise.resolve(cache as unknown as Cache) },
    fetch: (url) => {
      calls.push(url);
      const b = Object.entries(bodies).find(([p]) => url.endsWith(p))?.[1];
      if (b === undefined) return Promise.reject(new TypeError('offline'));
      return Promise.resolve(
        typeof b === 'number' ? new Response(null, { status: b }) : new Response(b, { status: 200 }),
      );
    },
  });
  return { store, saved, calls };
}

describe('ModelStore（REAL-11・ADR 0018）', () => {
  it('ないものだけを取り、進み具合を伝え、確かめて読む。使わなくなったものは消す', async () => {
    const { store, saved, calls } = setup({ 'a.onnx': 'aaaa', 'b.onnx': 'bb' });
    saved.set('https://app.test/models/old/asr/a.onnx', new Uint8Array(1));
    const progress: [number, number][] = [];
    await store.download((l, t) => progress.push([l, t]));
    expect(progress.at(-1)).toEqual([6, 6]);
    expect(store.url(A)).toBe(`https://app.test/models/${A.sha256.slice(0, 16)}/asr/a.onnx`);
    expect([...saved.keys()]).toEqual([store.url(A), store.url(B)]);
    expect(new TextDecoder().decode(await store.read(A))).toBe('aaaa');
    await store.download(() => undefined);
    expect(calls).toHaveLength(2);
  });
  it('中身が違えば消して失敗にし、取り直せる', async () => {
    const { store } = setup({ 'a.onnx': 'xxxx', 'b.onnx': 'bb' });
    await store.download(() => undefined);
    await expect(store.read(A)).rejects.toThrow('正しくない');
    expect(await store.missing()).toEqual([A]);
  });
  it('途中で失敗しても、終わったファイルは残る', async () => {
    const { store } = setup({ 'a.onnx': 'aaaa' });
    await expect(store.download(() => undefined)).rejects.toThrow('通信できません');
    expect(await store.missing()).toEqual([B]);
    const { store: s2 } = setup({ 'a.onnx': 404 });
    await expect(s2.download(() => undefined)).rejects.toThrow('404');
  });
});
