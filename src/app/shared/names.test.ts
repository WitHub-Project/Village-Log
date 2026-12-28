import { describe, expect, it } from 'vitest';
import { fixHeardNames } from './names';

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
