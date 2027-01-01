import { describe, expect, it } from 'vitest';
import { isLowMemory, ROLE_HINTS, speechHints } from './speech';

describe('音声入力の設定（REAL-02）', () => {
  it('登録する語はプレイヤー名・読み（「さん」を付けた形も）・役職名（重なりを除く）', () => {
    const hints = speechHints([{ name: 'アリス', reading: 'ありす' }, { name: 'タク' }, { name: 'アリス' }]);
    expect(hints.slice(0, 6)).toEqual(['アリス', 'アリスさん', 'ありす', 'ありすさん', 'タク', 'タクさん']);
    expect(hints).toHaveLength(6 + ROLE_HINTS.length);
    expect(hints).toContain('占い師');
    // 名前を書かなかった席は、番号の呼び方で渡す（UX-16）
    expect(speechHints([{ name: '3' }])[0]).toBe('3番');
  });
  it('メモリの少ない端末（4GB 以下、分からなければ少ない）', () => {
    expect(isLowMemory(2)).toBe(true);
    expect(isLowMemory(4)).toBe(true);
    expect(isLowMemory(8)).toBe(false);
    expect(isLowMemory(undefined)).toBe(true);
  });
});
