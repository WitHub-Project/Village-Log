import { describe, expect, it, vi } from 'vitest';
import { CHARACTER_VOICES, type CharacterVoice } from '@domain/voice/cast';
import { castReader, deviceReader, type VoiceEngine } from './line-reader';
import type { Speaker } from './tts';

const REN = CHARACTER_VOICES['ren']!;
const HARU = CHARACTER_VOICES['haru']!;
const settle = () => new Promise((r) => setTimeout(r, 0));

function setup(opts: { downloadBytes?: number; fail?: boolean } = {}) {
  /** 音の出口が動いているか。 */
  const sound = { ok: true };
  let loaded!: () => void;
  const loading = new Promise<void>((resolve) => (loaded = resolve));
  const made: string[] = [];
  const played: { text: string; rate: number }[] = [];
  let finish: ((played: boolean) => void) | undefined;
  const engine = {
    status: () => Promise.resolve({ downloadBytes: opts.downloadBytes ?? 0 }),
    prepare: () => loading.then(() => (opts.fail ? Promise.reject(new Error('通信できません')) : undefined)),
    speak: (text: string, voice: CharacterVoice) => {
      made.push(`${voice === REN ? 'ren' : 'haru'}:${text}`);
      if (text === '固まる') return new Promise<never>(() => undefined);
      return text === '…'
        ? Promise.reject(new Error('読むところがない'))
        : Promise.resolve({ audio: new Float32Array(text.length), sampleRate: 24000, text });
    },
    close: vi.fn(),
  } satisfies VoiceEngine;
  const output = {
    unlock: vi.fn(() => void (sound.ok = true)),
    play: (clip: object, rate: number) => {
      played.push({ text: (clip as { text: string }).text, rate });
      if (!sound.ok) return Promise.resolve(false);
      return new Promise<boolean>((r) => (finish = r));
    },
    stop: () => finish?.(true),
    close: vi.fn(),
  };
  const said: string[] = [];
  const fallback = {
    say: (by: string, text: string) => void said.push(`${by}:${text}`),
    speaking: () => said.length > 0,
    stop: vi.fn(),
    close: vi.fn(),
  };
  const reader = castReader({ voices: { ren: REN, haru: HARU }, fallback, engine, output, speakLimitMs: 20 });
  return { reader, engine, output, made, played, said, loaded, sound, end: () => finish?.(true) };
}

describe('CPU のセリフを読む（UX-25）', () => {
  it('話す人の声で、1つずつ順に読む。読み終わるまで speaking', async () => {
    const t = setup();
    t.loaded();
    await settle();
    expect(t.reader.state.value).toEqual({ kind: 'ready' });
    t.reader.say('ren', '一つ目');
    t.reader.say('haru', '二つ目');
    await settle();
    expect(t.played).toEqual([{ text: '一つ目', rate: REN.size }]);
    expect(t.reader.speaking()).toBe(true);
    t.end();
    await settle();
    expect(t.played.map((p) => p.text)).toEqual(['一つ目', '二つ目']);
    expect(t.made).toEqual(['ren:一つ目', 'haru:二つ目']);
    t.end();
    await settle();
    expect(t.reader.speaking()).toBe(false);
  });

  it('用意の間は最後の1つだけ取っておく。取っている間は議論を待たせない', async () => {
    for (const downloadBytes of [0, 10_000_000]) {
      const t = setup({ downloadBytes });
      await settle();
      expect(t.reader.state.value).toEqual({ kind: 'preparing', downloadBytes });
      t.reader.say('ren', '古い');
      t.reader.say('haru', '新しい');
      expect(t.reader.speaking()).toBe(downloadBytes === 0);
      t.loaded();
      await settle();
      expect(t.played.map((p) => p.text)).toEqual(['新しい']);
    }
  });

  it('用意できなければ、待っていたセリフから端末の声で読む', async () => {
    const t = setup({ fail: true });
    t.reader.say('ren', '待つ');
    t.loaded();
    await settle();
    t.reader.say('haru', '次');
    expect(t.said).toEqual(['ren:待つ', 'haru:次']);
    expect(t.reader.state.value).toEqual({ kind: 'device' });
    expect(t.reader.speaking()).toBe(true);
    expect(t.engine.close).toHaveBeenCalled();
  });

  it('止めると、鳴っている声も、作りかけも、待っている分も捨てる。そのあとはまた読める', async () => {
    const t = setup();
    t.loaded();
    await settle();
    t.reader.say('ren', '鳴っている');
    t.reader.say('ren', '待っている');
    await settle();
    t.reader.stop();
    await settle();
    expect(t.reader.speaking()).toBe(false);
    t.reader.say('ren', '作りかけ');
    t.reader.stop();
    await settle();
    t.reader.say('ren', 'また読む');
    await settle();
    expect(t.played.map((p) => p.text)).toEqual(['鳴っている', 'また読む']);
  });

  it('読めない文は飛ばして、次を読む。閉じたら Worker も終える', async () => {
    const t = setup();
    t.loaded();
    await settle();
    t.reader.say('ren', '…');
    t.reader.say('ren', '次');
    await settle();
    expect(t.played.map((p) => p.text)).toEqual(['次']);
    t.reader.close();
    t.reader.close();
    expect(t.engine.close).toHaveBeenCalledTimes(1);
    expect(t.output.close).toHaveBeenCalledTimes(1);
  });

  it('音の出口が止まったら知らせ、画面を押したら最後のセリフから読む（UX-27）', async () => {
    const t = setup();
    t.loaded();
    await settle();
    t.sound.ok = false;
    t.reader.say('ren', '鳴らない');
    await settle();
    expect(t.reader.state.value).toEqual({ kind: 'muted' });
    // 議論は待たせない
    expect(t.reader.speaking()).toBe(false);
    t.reader.say('ren', '古い');
    t.reader.say('haru', '最後');
    await settle();
    expect(t.played.map((p) => p.text)).toEqual(['鳴らない']);
    t.reader.unlock();
    await settle();
    expect(t.reader.state.value).toEqual({ kind: 'ready' });
    expect(t.played.map((p) => p.text)).toEqual(['鳴らない', '最後']);
  });

  it('声を作る処理が止まったら、そのセリフから端末の声で読む', async () => {
    const t = setup();
    t.loaded();
    await settle();
    t.reader.say('ren', '固まる');
    t.reader.say('haru', '次');
    await vi.waitFor(() => expect(t.reader.state.value).toEqual({ kind: 'device' }));
    expect(t.said).toEqual(['ren:固まる', 'haru:次']);
    expect(t.engine.close).toHaveBeenCalled();
  });

  it('続けて声にできなければ、端末の声に切り替える', async () => {
    const t = setup();
    t.loaded();
    await settle();
    for (let i = 0; i < 3; i++) t.reader.say('ren', '…');
    await vi.waitFor(() => expect(t.reader.state.value).toEqual({ kind: 'device' }));
  });

  it('音の出口を作れずに例外になっても、読んでいる途中のまま残さない（UX-31）', async () => {
    const t = setup();
    t.loaded();
    await settle();
    t.output.play = () => {
      throw new Error('音の出口を作れない');
    };
    t.reader.say('ren', '読めない');
    await settle();
    expect(t.reader.speaking()).toBe(false);
    expect(t.reader.state.value).toEqual({ kind: 'muted' });
  });

  it('用意の間に閉じたら、あとから読まない', async () => {
    const t = setup();
    t.reader.say('ren', '読まない');
    t.reader.close();
    t.loaded();
    await settle();
    expect([t.played, t.said]).toEqual([[], []]);
  });

  it('端末の声では、性格の高さと速さで読む', () => {
    const spoken: unknown[] = [];
    const stop = vi.fn();
    const speaker = {
      speak: (text: string, opts: object) => spoken.push([text, opts]),
      speaking: () => true,
      stop,
    } as unknown as Speaker;
    const r = deviceReader(speaker, { p2: { pitch: 0.8, rate: 1 } });
    r.say('p2', 'やあ');
    r.say('p3', 'どうも');
    expect(spoken).toEqual([
      ['やあ', { pitch: 0.8, rate: 1 }],
      ['どうも', {}],
    ]);
    expect(r.speaking()).toBe(true);
    r.stop();
    r.close();
    expect(stop).toHaveBeenCalledTimes(2);
  });
});
