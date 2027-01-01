import { describe, expect, it } from 'vitest';
import { fixHeardNames, fixHeardCo } from './names';

describe('声から起こした文の名前（UX-32）', () => {
  it('「大和」を、村にいる「ヤマト」に直す', () => {
    expect(fixHeardNames('大和さんに投票します。大和が怪しい', ['あなた', 'ヤマト'])).toBe(
      'ヤマトさんに投票します。ヤマトが怪しい',
    );
  });
  it('ヤマトのいない村と、「大和」と書く人のいる村では、そのまま', () => {
    expect(fixHeardNames('大和さんに投票します', ['あなた', 'レン'])).toBe('大和さんに投票します');
    expect(fixHeardNames('大和さんに投票します', ['大和', 'ヤマト'])).toBe('大和さんに投票します');
  });
});

describe('声から起こした文の「CO」を直す（REAL-13）', () => {
  it.each([
    ['占い師使用をします。レンさんは白でした。', '占い師COします。レンさんは白でした。'],
    ['占い師用をします。', '占い師COします。'],
    ['占い師擁します。', '占い師COします。'],
    ['霊能者使用します。', '霊能者COします。'],
    ['霊能しようです。', '霊能COです。'],
    ['対抗ceoします。', '対抗COします。'],
    ['占い師で使用します。', '占い師でCOします。'],
    ['占い師のcoは2人です。', '占い師のCOは2人です。'],
  ])('%s → %s', (heard, text) => expect(fixHeardCo(heard)).toBe(text));
  it.each([
    '占い師信用します。',
    '占い師を使用します。',
    '騎士用です。',
    '今日は使用します。',
    'confirmします。',
  ])('ほかの意味になる文は直さない: %s', (text) => expect(fixHeardCo(text)).toBe(text));
});
