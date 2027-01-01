import type { AudioSource } from '@withub-project/witcore/speech';
import { describe, expect, it } from 'vitest';
import { describeSpeechContract } from '../../tests/contract/witcore.contract';
import { PressEngine } from './press-engine';

const WINDOW = 512;
/** 話し声は値そのものを話した内容の番号にし、無音は0にする。 */
const say = (n: number, windows = 20) => new Float32Array(WINDOW * windows).fill(n);
const silence = (windows = 30) => new Float32Array(WINDOW * windows);
const concat = (...xs: Float32Array[]) => {
  const out = new Float32Array(xs.reduce((n, x) => n + x.length, 0));
  let at = 0;
  for (const x of xs) {
    out.set(x, at);
    at += x.length;
  }
  return out;
};

function setup(texts: readonly string[], presses: Float32Array[], frame = 700) {
  const heard: Float32Array[] = [];
  const log: string[] = [];
  const audio: AudioSource = {
    start: (onFrame) => {
      log.push('start');
      const sound = presses.shift() ?? new Float32Array(0);
      for (let i = 0; i < sound.length; i += frame) onFrame(sound.slice(i, i + frame));
    },
    stop: () => void log.push('stop'),
  };
  const words: string[][] = [];
  const engine = new PressEngine(audio, (hints) => {
    words.push([...hints]);
    return Promise.resolve({
      modelVersion: 'fake-1',
      vad: {
        process: (w) => Promise.resolve(w[0]! > 0 ? 1 : 0),
        reset: () => undefined,
        release: () => Promise.resolve(void log.push('vad')),
      },
      transcribe: (samples) => {
        heard.push(samples);
        const n = Math.max(...samples);
        if (n === 9) return Promise.reject(new Error('認識に失敗'));
        return Promise.resolve(texts[n - 1] ?? '');
      },
      release: () => Promise.resolve(void log.push('asr')),
    });
  });
  return { engine, heard, log, words };
}

describeSpeechContract('PressEngine', (script) => {
  const texts = script.flatMap((s) => s.segments.map((x) => x.text));
  let n = 0;
  const presses = script.map((s) => concat(silence(), ...s.segments.flatMap(() => [say(++n), silence()])));
  return setup(texts, presses).engine;
});

describe('PressEngine（REAL-13）', () => {
  it('登録する語を渡し、無音で区切れない残りも離したときに文字にして、つなぐ', async () => {
    const { engine, words } = setup(['私は', '占い師です'], [concat(say(1), silence(), say(2))]);
    expect(await engine.init({ lang: 'ja-JP', hints: ['レン'] })).toEqual({
      mode: 'chibi-asr-v2',
      modelVersion: 'fake-1',
    });
    expect(words).toEqual([['レン']]);
    engine.start(() => undefined);
    expect(await engine.stop()).toMatchObject({ text: '私は占い師です', confidence: 1 });
  });
  it('話し声がなければ文字起こしを呼ばず、文字にならなければ null', async () => {
    const { engine, heard } = setup([' '], [silence(), say(1)]);
    await engine.init({ lang: 'ja-JP' });
    engine.start(() => undefined);
    expect(await engine.stop()).toBeNull();
    expect(heard).toHaveLength(0);
    engine.start(() => undefined);
    expect(await engine.stop()).toBeNull();
    expect(heard).toHaveLength(1);
  });
  it('文字にした音はゼロで埋める。認識に失敗しても同じで、stop が失敗し、続けて押せる', async () => {
    const { engine, heard } = setup(['はい'], [say(9), say(1)]);
    await engine.init({ lang: 'ja-JP' });
    engine.start(() => undefined);
    await expect(engine.stop()).rejects.toThrow('認識に失敗');
    engine.start(() => undefined);
    expect((await engine.stop())?.text).toBe('はい');
    expect(heard.every((s) => s.every((x) => x === 0))).toBe(true);
  });
  it('離した直後に押しても混ざらない', async () => {
    const { engine, log } = setup(['一', '二'], [say(1), say(2)]);
    await engine.init({ lang: 'ja-JP' });
    engine.start(() => undefined);
    const first = engine.stop();
    engine.start(() => undefined);
    expect((await first)?.text).toBe('一');
    expect((await engine.stop())?.text).toBe('二');
    expect(log).toEqual(['start', 'stop', 'start', 'stop']);
  });
  it('終わったらモデルを返す。読み込む前・録音中・終わった後は押せない', async () => {
    const { engine, log } = setup(['一'], [say(1)]);
    expect(() => engine.start(() => undefined)).toThrow();
    await engine.init({ lang: 'ja-JP' });
    engine.start(() => undefined);
    expect(() => engine.start(() => undefined)).toThrow();
    engine.dispose();
    await new Promise((r) => setTimeout(r, 5));
    expect(log).toEqual(['start', 'stop', 'vad', 'asr']);
    expect(() => engine.start(() => undefined)).toThrow();
  });
});
