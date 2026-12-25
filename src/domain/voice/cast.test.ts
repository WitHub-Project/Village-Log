import { describe, expect, it } from 'vitest';
import characters from '../../../content/characters.v1.json';
import lines from '../../../content/cpu-lines.v2.json';
import { CHARACTER_VOICES, speakingPitch, speakingSpeed } from './cast';
import { READINGS } from './readings';
import { naturalPitch } from './speaker';

const cast = characters.characters.map((c) => ({ ...c, v: CHARACTER_VOICES[c.id]! }));

describe('CPU の声（UX-25）', () => {
  it('配信データのキャラクター全員に、性別に合った声がある', () => {
    expect(Object.keys(CHARACTER_VOICES).sort()).toEqual(characters.characters.map((c) => c.id).sort());
    const pitches = (g: string) => cast.filter((c) => c.gender === g).map((c) => c.v.hz);
    const blends = (g: string) => cast.filter((c) => c.gender === g).map((c) => c.v.blend);
    // 低い女性と高い男性は、高さだけなら重なる。声の持ち主は重ならない
    expect(Math.max(...blends('male'))).toBeLessThan(Math.min(...blends('female')));
    expect(Math.max(...pitches('male'))).toBeLessThan(Math.max(...pitches('female')) / 1.5);
  });

  it('同じ性別のどの2人も、聞き分けられるくらい違う', () => {
    for (const a of cast)
      for (const b of cast) {
        if (a.id >= b.id || a.gender !== b.gender) continue;
        // それぞれ、これくらい変われば違いが分かるという幅で割って足す
        const gap =
          Math.abs(12 * Math.log2(a.v.hz / b.v.hz)) / 2 +
          Math.abs(a.v.blend - b.v.blend) / 0.25 +
          Math.abs(a.v.breath - b.v.breath) / 0.5 +
          Math.abs(a.v.clarity - b.v.clarity) / 0.15 +
          Math.abs(a.v.rough - b.v.rough) / 2 +
          Math.abs(a.v.size - b.v.size) / 0.06 +
          Math.abs(a.v.speed - b.v.speed) / 0.12 +
          Math.abs(a.v.tone - b.v.tone) / 4;
        expect([a.id, b.id, gap > 1.5]).toEqual([a.id, b.id, true]);
      }
  });

  it('響きを再生の速さで変える分を、読む速さと高さで打ち消す', () => {
    for (const { v } of cast) {
      expect(speakingSpeed(v) * v.size).toBeCloseTo(v.speed);
      expect(Math.exp(speakingPitch(v)) * v.size).toBeCloseTo(v.hz / naturalPitch(v.blend));
    }
  });

  it('読みを決めた語はカタカナで、セリフに出てくる', () => {
    const texts = lines.sets.flatMap((s) => s.lines.map((l) => l.text));
    for (const [word, reading] of READINGS) {
      expect(reading).toMatch(/^[ァ-ヶー']+$/);
      expect([word, texts.some((t) => t.includes(word))]).toEqual([word, true]);
    }
  });
});
