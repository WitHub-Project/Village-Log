import { describe, expect, it } from 'vitest';
import type { PlayerId } from '@domain/types';
import { tagLabel } from './log';

const p = (s: string) => s as PlayerId;
const nameOf = (x: PlayerId) => ({ a: 'アリス', b: 'タク' })[x as 'a' | 'b'] ?? '?';

describe('ログのタグの文言（UI-08）', () => {
  it('発言から作る事実は定型の文言、それ以外は出さない', () => {
    expect(tagLabel({ kind: 'co', day: 1, by: p('a'), role: 'seer' }, nameOf)).toBe('占い師CO');
    expect(tagLabel({ kind: 'divine', day: 1, by: p('a'), target: p('b'), result: 'black' }, nameOf)).toBe(
      '占い: タク 黒',
    );
    expect(tagLabel({ kind: 'medium', day: 2, by: p('a'), target: p('b'), result: 'white' }, nameOf)).toBe(
      '霊能: タク 白',
    );
    expect(tagLabel({ kind: 'relation', day: 1, from: p('a'), to: p('b'), type: 'suspect' }, nameOf)).toBe(
      'タクを疑う',
    );
    expect(tagLabel({ kind: 'relation', day: 1, from: p('a'), to: p('b'), type: 'question' }, nameOf)).toBe(
      'タクに質問',
    );
    expect(tagLabel({ kind: 'voteDeclare', day: 1, by: p('a'), target: p('b') }, nameOf)).toBe(
      '投票宣言: タク',
    );
    expect(tagLabel({ kind: 'guardClaim', day: 2, by: p('a'), target: p('b') }, nameOf)).toBe('護衛: タク');
    expect(tagLabel({ kind: 'nonCo', day: 1, by: p('a') }, nameOf)).toBe('非CO');
    expect(tagLabel({ kind: 'coWithdraw', day: 1, by: p('a') }, nameOf)).toBe('CO 取り下げ');
    expect(tagLabel({ kind: 'talk', day: 1, by: p('a'), mentions: [] }, nameOf)).toBeUndefined();
    expect(tagLabel({ kind: 'execute', day: 1, target: p('b') }, nameOf)).toBeUndefined();
  });
});
