import { describe, expect, it } from 'vitest';
import { afterYou, beforeVote, LINE_INTERVAL_MS, pauseAfter } from './pace';

const after = (length: number, toYou = false) =>
  pauseAfter({ text: 'あ'.repeat(length), toYou }, LINE_INTERVAL_MS);

describe('CPU の発言の間（ADR 0035）', () => {
  it('セリフのほとんどの長さ（26文字まで）は、1秒に5文字より速く読まなくても読み終えられる', () => {
    for (let n = 1; n <= 26; n++) expect(after(n) / 1000).toBeGreaterThanOrEqual(n / 5);
  });

  it('真ん中の長さ（18文字）のあとは約4.5秒。長いほど待ち、上限がある', () => {
    expect(after(18)).toBeCloseTo(4544, 0);
    expect(after(26)).toBeGreaterThan(after(18));
    expect(after(200)).toBe(after(100));
  });

  it('あなたへの問いかけのあとは2倍待つ', () => {
    expect(after(18, true)).toBe(after(18) * 2);
  });

  it('あなたの発言のあとと投票までの間は、4秒台と8秒台', () => {
    expect(afterYou(LINE_INTERVAL_MS)).toBeCloseTo(4160, 0);
    expect(beforeVote(LINE_INTERVAL_MS)).toBeCloseTo(8320, 0);
  });
});
