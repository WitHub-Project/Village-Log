import { afterEach, describe, expect, it } from 'vitest';
import { PortAudio } from './port-audio';

const ports: MessagePort[] = [];
afterEach(() => ports.splice(0).forEach((p) => p.close()));

function setup(timeoutMs?: number) {
  const audio = new PortAudio(timeoutMs);
  const { port1, port2 } = new MessageChannel();
  ports.push(port1, port2);
  audio.attach(port2);
  const got: number[] = [];
  return { audio, port: port1, got, onFrame: (f: Float32Array) => void got.push(f[0]!) };
}
const frame = (v: number) => new Float32Array([v]);
const settle = () => new Promise((r) => setTimeout(r, 20));

describe('PortAudio（REAL-11）', () => {
  it('用意より先に届いた音を溜めて渡し、end までの音を渡しきってから止まる', async () => {
    const { audio, port, got, onFrame } = setup();
    port.postMessage({ begin: 1 });
    port.postMessage(frame(1));
    await settle();
    audio.expect(1);
    audio.start(onFrame);
    port.postMessage(frame(2));
    port.postMessage(frame(3));
    port.postMessage({ end: 1 });
    await audio.stop();
    expect(got).toEqual([1, 2, 3]);
  });
  it('begin より先に start が来ても、その回の音だけを渡す', async () => {
    const { audio, port, got, onFrame } = setup();
    port.postMessage({ begin: 1 });
    port.postMessage(frame(1));
    await settle();
    audio.expect(2);
    audio.start(onFrame);
    port.postMessage({ end: 1 });
    port.postMessage({ begin: 2 });
    port.postMessage(frame(2));
    port.postMessage({ end: 2 });
    await audio.stop();
    expect(got).toEqual([2]);
  });
  it('渡した音はゼロで埋める', async () => {
    const { audio, port } = setup();
    const kept: Float32Array[] = [];
    audio.expect(1);
    audio.start((f) => void kept.push(f));
    port.postMessage({ begin: 1 });
    port.postMessage(frame(5));
    port.postMessage({ end: 1 });
    await audio.stop();
    expect(kept.map((f) => f[0])).toEqual([0]);
  });
  it('end が届かなくても、上限まで待って止まる。遅れて届いた音は使わない', async () => {
    const { audio, port, got, onFrame } = setup(30);
    audio.expect(1);
    audio.start(onFrame);
    port.postMessage({ begin: 1 });
    port.postMessage(frame(1));
    await audio.stop();
    port.postMessage(frame(2));
    await settle();
    audio.start(onFrame);
    expect(got).toEqual([1]);
  });
  it('無音でない音が届いたかを、回ごとに答える（UX-34）', async () => {
    const { audio, port, onFrame } = setup();
    for (const [n, v] of [
      [1, 0.1],
      [2, 0],
    ] as const) {
      audio.expect(n);
      audio.start(onFrame);
      port.postMessage({ begin: n });
      port.postMessage(frame(v));
      port.postMessage({ end: n });
      await audio.stop();
      expect(audio.sound).toBe(v !== 0);
    }
  });
});
