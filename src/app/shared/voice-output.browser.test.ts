import { expect, it, vi } from 'vitest';
import { openVoiceOutput } from './voice-output';

const clip = (seconds: number) => ({
  audio: new Float32Array(Math.round(24000 * seconds)),
  sampleRate: 24000,
});

// Playwright の Windows 用の WebKit には AudioContext がない
const test = it.skipIf(typeof AudioContext === 'undefined');
test('止めると、音を出せない間（画面を押す前）でも待たせない。次を鳴らすと前は終わる（UX-25）', async () => {
  const out = openVoiceOutput(60_000);
  out.unlock();
  const first = out.play(clip(30), 0.9);
  const second = out.play(clip(30), 1.1);
  await first;
  let done = false;
  void second.then(() => (done = true));
  await new Promise((r) => setTimeout(r, 50));
  expect(done).toBe(false);
  out.stop();
  await second;
  out.stop();
  const last = out.play(clip(30), 1);
  out.close();
  await last;
});

test('音の出口が動いていなければ待たせずに知らせ、次に画面を押したときに作り直す（UX-27）', async () => {
  // 画面を離れて戻った iPhone のように、起こしても動かない AudioContext にする
  const state = vi.spyOn(AudioContext.prototype, 'state', 'get').mockReturnValue('suspended');
  const out = openVoiceOutput(50);
  const start = performance.now();
  const close = vi.spyOn(AudioContext.prototype, 'close');
  expect(await out.play(clip(30), 1)).toBe(false);
  expect(performance.now() - start).toBeLessThan(5000);
  expect(close).not.toHaveBeenCalled();
  out.unlock();
  expect(close).toHaveBeenCalledTimes(1);
  close.mockRestore();
  out.close();
  state.mockRestore();
});
