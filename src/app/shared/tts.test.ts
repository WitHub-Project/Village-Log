import { describe, expect, it } from 'vitest';
import { createSpeaker, japaneseVoices } from './tts';

function fake() {
  const spoken: { text: string; lang: string; pitch: number; rate: number; voice: unknown }[] = [];
  const voices = [
    { name: 'Alex', lang: 'en-US', voiceURI: 'alex' },
    { name: 'Kyoko', lang: 'ja-JP', voiceURI: 'kyoko' },
    { name: 'Otoya', lang: 'ja_JP', voiceURI: 'otoya' },
  ];
  return {
    spoken,
    deps: {
      synth: {
        getVoices: () => voices,
        speak: (u: unknown) => spoken.push(u as (typeof spoken)[number]),
        cancel: () => spoken.splice(0),
      },
      makeUtterance: (text: string) => ({ text, lang: '', pitch: 1, rate: 1, voice: undefined as unknown }),
    },
  };
}

describe('読み上げ（UX-01）', () => {
  it('日本語の声だけを選択肢にする', () => {
    expect(japaneseVoices(fake().deps)).toEqual([
      { name: 'Kyoko', id: 'kyoko' },
      { name: 'Otoya', id: 'otoya' },
    ]);
    expect(japaneseVoices({})).toEqual([]);
  });

  it('選んだ声（なければ日本語の最初の声）で、高さと速さを付けて読む', () => {
    const f = fake();
    createSpeaker('otoya', f.deps).speak('こんにちは', { pitch: 0.9, rate: 0.85 });
    createSpeaker('none', f.deps).speak('やあ');
    expect(
      f.spoken.map((u) => [u.lang, u.pitch, u.rate, (u.voice as { voiceURI: string }).voiceURI]),
    ).toEqual([
      ['ja-JP', 0.9, 0.85, 'otoya'],
      ['ja-JP', 1, 1, 'kyoko'],
    ]);
  });

  it('同じ内容は1日に1回だけ。読み上げのない端末では何もしない', () => {
    const f = fake();
    const s = createSpeaker(undefined, f.deps);
    expect(s.speakOnce(1, '矛盾')).toBe(true);
    expect(s.speakOnce(1, '矛盾')).toBe(false);
    expect(s.speakOnce(2, '矛盾')).toBe(true);
    expect(f.spoken).toHaveLength(2);
    s.stop();
    expect(f.spoken).toHaveLength(0);
    const none = createSpeaker(undefined, {});
    expect(none.available).toBe(false);
    none.speak('x');
    none.stop();
  });
});
