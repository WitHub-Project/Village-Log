import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

type Msg = Float32Array | { begin: number } | { end: number };
interface Capture {
  port: { onmessage(e: { data: unknown }): void };
  process(inputs: Float32Array[][]): boolean;
}

/** public/worklets/capture.js を、AudioWorklet の代わりの環境で動かす。 */
function load(sampleRate: number) {
  let Ctor!: new () => Capture;
  runInNewContext(readFileSync('public/worklets/capture.js', 'utf8'), {
    AudioWorkletProcessor: class {
      port = {};
    },
    registerProcessor: (_n: string, c: new () => Capture) => (Ctor = c),
    sampleRate,
    Float32Array,
  });
  const node = new Ctor();
  const out: Msg[] = [];
  const send = (data: unknown) => node.port.onmessage({ data });
  send({ port: { postMessage: (m: Msg) => out.push(m) } });
  return { node, out, send, samples: () => out.flatMap((m) => (m instanceof Float32Array ? [...m] : [])) };
}
const block = (n: number, v: number) => [[new Float32Array(n).fill(v)]];

describe('マイクの取り込みの Worklet（REAL-11）', () => {
  it('押している間の音だけを、begin と end の間に渡す', () => {
    const { node, out, send, samples } = load(16000);
    node.process(block(128, 1));
    send({ begin: 1 });
    for (let i = 0; i < 5; i++) node.process(block(128, 0.5));
    send({ end: 1 });
    node.process(block(128, 1));
    expect(out[0]).toEqual({ begin: 1 });
    expect(out.at(-1)).toEqual({ end: 1 });
    expect(samples()).toHaveLength(640);
    expect(new Set(samples())).toEqual(new Set([0.5]));
  });
  it.each([48000, 44100])('%i Hz のマイクを16kHzにする', (rate) => {
    const { node, send, samples } = load(rate);
    send({ begin: 1 });
    for (let i = 0; i < rate; i += 100) node.process(block(100, 0.25));
    send({ end: 1 });
    expect(Math.abs(samples().length - 16000)).toBeLessThanOrEqual(1);
    expect(samples().every((x) => Math.abs(x - 0.25) < 1e-6)).toBe(true);
  });
  it('閉じたら止まる', () => {
    const { node, send } = load(16000);
    expect(node.process([[]])).toBe(true);
    send({ close: true });
    expect(node.process([[]])).toBe(false);
  });
});
