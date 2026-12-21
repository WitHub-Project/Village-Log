import { rank } from '@withub-project/witcore/scoring';
import { describe, expect, it } from 'vitest';
import { FakeEmbedder, ScriptedSpeechEngine } from '../../src/domain/ports/fakes';
import { describeEmbedderContract, describeRankContract, describeSpeechContract } from './witcore.contract';

describeEmbedderContract('FakeEmbedder', () => new FakeEmbedder());
describeRankContract('witcore/scoring', rank);
describeSpeechContract('ScriptedSpeechEngine', (script) => new ScriptedSpeechEngine(script));

describe('ScriptedSpeechEngine の補助', () => {
  it('stop でバッファを捨てた印が立ち、破棄後は押せない', async () => {
    const e = new ScriptedSpeechEngine([{ segments: [], final: null }]);
    await e.init({ lang: 'ja-JP' });
    e.start(() => undefined);
    expect(e.bufferCleared).toBe(false);
    expect(() => e.start(() => undefined)).toThrow();
    await e.stop();
    expect(e.bufferCleared).toBe(true);
    expect(e.remaining).toBe(0);
    e.dispose();
    expect(() => e.start(() => undefined)).toThrow();
  });
  it('メモリの少ない端末では端末内認識を返す', async () => {
    const e = new ScriptedSpeechEngine([], 'whisper');
    expect((await e.init({ lang: 'ja-JP' })).mode).toBe('whisper');
    expect((await e.init({ lang: 'ja-JP', lowMemory: true })).mode).toBe('native-local');
  });
});

describe('FakeEmbedder の補助', () => {
  it('空文字は零ベクトルで、類似度は0', () => {
    const e = new FakeEmbedder();
    const z = e.embedOne('');
    expect(z.every((x) => x === 0)).toBe(true);
    expect(e.similarity(z, e.embedOne('a'))).toBe(0);
  });
  it('次元の違うベクトルは比べられない', () => {
    const e = new FakeEmbedder();
    expect(() => e.similarity(new Float32Array(2), new Float32Array(3))).toThrow();
  });
});
