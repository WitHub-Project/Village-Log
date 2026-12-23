import { describe, expect, it } from 'vitest';
import { chosenVoiceId, createGate, createSpeaker, japaneseVoices } from './tts';

const KYOKO = 'com.apple.voice.compact.ja-JP.Kyoko';
const KYOKO_LITE = 'com.apple.voice.super-compact.ja-JP.Kyoko';
const ja = (name: string, voiceURI: string, localService = true) => ({
  name,
  lang: 'ja-JP',
  voiceURI,
  localService,
});

function fake(list?: readonly { name: string; lang: string; voiceURI: string; localService?: boolean }[]) {
  const spoken: { text: string; lang: string; pitch: number; rate: number; voice: unknown }[] = [];
  const voices = list ?? [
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
    none.tryOut('x');
    none.stop();
  });

  it('同じ名前の声は、いちばんよい1つだけを選択肢にする（ADR 0034）', () => {
    for (const list of [
      [ja('Kyoko', KYOKO_LITE), ja('Kyoko', KYOKO)],
      [ja('Kyoko', KYOKO), ja('Kyoko', KYOKO_LITE)],
    ]) {
      const { deps, spoken } = fake(list);
      expect(japaneseVoices(deps)).toEqual([{ name: 'Kyoko', id: KYOKO }]);
      // 外した方を選んで保存してあった人は、残した方で読む
      expect(chosenVoiceId(KYOKO_LITE, deps)).toBe(KYOKO);
      expect(chosenVoiceId(KYOKO, deps)).toBe(KYOKO);
      expect(chosenVoiceId('gone', deps)).toBe('');
      expect(chosenVoiceId(undefined, deps)).toBe('');
      for (const id of [KYOKO_LITE, undefined]) createSpeaker(id, deps).speak('やあ');
      expect(spoken.map((u) => (u.voice as { voiceURI: string }).voiceURI)).toEqual([KYOKO, KYOKO]);
    }
    const best = fake([
      ja('Kyoko', KYOKO),
      ja('Kyoko', 'com.apple.voice.enhanced.ja-JP.Kyoko'),
      ja('Kyoko', 'com.apple.voice.premium.ja-JP.Kyoko'),
    ]);
    expect(japaneseVoices(best.deps)[0]!.id).toContain('premium');
  });

  it('自動は、端末の中の声と機械的でない声を先にする。選んだ声はそのまま使う', () => {
    const f = fake([
      ja('Web', 'web', false),
      ja('Eddy', 'com.apple.eloquence.ja-JP.Eddy'),
      ja('Kyoko', KYOKO),
    ]);
    expect(japaneseVoices(f.deps).map((v) => v.name)).toEqual(['Web', 'Eddy', 'Kyoko']);
    createSpeaker(undefined, f.deps).speak('やあ');
    createSpeaker('web', f.deps).speak('やあ');
    expect(f.spoken.map((u) => (u.voice as { voiceURI: string }).voiceURI)).toEqual([KYOKO, 'web']);
  });

  it('画面を押すまでは最後の1つだけを待たせ、押したときに読む（iPhone。ADR 0034）', () => {
    const f = fake();
    const gate = createGate();
    const s = createSpeaker(undefined, { ...f.deps, gate });
    s.speak('1つ目');
    expect(s.speakOnce(1, '2つ目')).toBe(true);
    expect(f.spoken).toHaveLength(0);
    let blank = 0;
    gate.open(() => blank++);
    expect(f.spoken.map((u) => u.text)).toEqual(['2つ目']);
    expect(blank).toBe(0);
    s.speak('3つ目');
    expect(f.spoken.map((u) => u.text)).toEqual(['2つ目', '3つ目']);
  });

  it('待たせた読み上げは、やめると読まない。声を試すと、押す前でも読む', () => {
    const f = fake();
    const gate = createGate();
    const s = createSpeaker(undefined, { ...f.deps, gate });
    s.speak('やめる');
    s.stop();
    let blank = 0;
    gate.open(() => blank++);
    expect([f.spoken.length, blank]).toEqual([0, 1]);

    const t = createSpeaker(undefined, { ...f.deps, gate: createGate() });
    t.speak('古い');
    t.tryOut('試す');
    t.speak('次');
    expect(f.spoken.map((u) => u.text)).toEqual(['試す', '次']);
    createSpeaker(undefined, { ...f.deps, synth: { ...f.deps.synth, speaking: true } }).tryOut('重ねない');
    expect(f.spoken).toHaveLength(2);
  });
});
