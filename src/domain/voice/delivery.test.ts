import { describe, expect, it } from 'vitest';
import { deliver, stretchTail } from './delivery';

const texts = (line: string) => deliver(line, 1).map((d) => d.text);
const one = (line: string, mood = 1) => deliver(line, mood)[0]!;

describe('セリフの言い方（UX-26）', () => {
  it('文に分け、終わりの印を付ける', () => {
    expect(texts('私は占い師です。ハルさんは白でした')).toEqual(['私は占い師です。', 'ハルさんは白でした。']);
    expect(texts('えっ、そうなの！？ショック…')).toEqual(['えっ、そうなの！？', 'ショック…。']);
    expect(texts('')).toEqual([]);
    expect(texts(' 。')).toEqual([]);
  });

  it('「？」のない質問は上げて読む。納得や推し量りは上げない', () => {
    for (const q of ['誰に投票しますか', 'レン、どうして黙ってたの', '役職はあるのか、希望はあるか'])
      expect(texts(q)).toEqual([`${q}？`]);
    for (const s of [
      '霊能を噛んできたか',
      '何かあったのでしょうか',
      '人狼に教えるだけだもの',
      'いいこと言うじゃないか',
    ])
      expect(texts(s)).toEqual([`${s}。`]);
  });

  it('強い調子は高く張り、言いよどみは低くゆっくりにする', () => {
    const [plain, strong, weak] = ['そうです', 'そうです！', 'そうです…'].map((t) => one(t));
    expect(strong!.lift).toBeGreaterThan(plain!.lift);
    expect(weak!.lift).toBeLessThan(plain!.lift);
    expect(strong!.speed).toBeGreaterThan(weak!.speed);
    expect(strong!.range).toBeGreaterThan(weak!.range);
    expect(one('そうです！', 1.4).lift).toBeGreaterThan(one('そうです！', 0.7).lift);
  });

  it('同じ文はいつも同じ、違う文は少しずつ違う言い方になる', () => {
    expect(deliver('私は村人です', 1)).toEqual(deliver('私は村人です', 1));
    const lifts = Array.from({ length: 40 }, (_, i) => one(`${i}番の人が怪しい`).lift);
    expect(new Set(lifts.map((v) => v.toFixed(3))).size).toBeGreaterThan(25);
    // 半音より大きくはぶれない
    for (const v of lifts) expect(Math.abs(v)).toBeLessThan(Math.LN2 / 12);
  });

  it('文の最後の母音だけを伸ばす', () => {
    const symbols = ['<bos>', 's', 'o', 'n', 'e', '_', '<eos>'];
    expect(stretchTail(symbols, Uint32Array.of(5, 4, 8, 4, 10, 6, 5), 1.2)).toEqual([5, 4, 8, 4, 12, 6, 5]);
    expect(stretchTail(['<bos>', '<eos>'], [5, 5], 2)).toEqual([5, 5]);
  });
});
