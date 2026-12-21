import { describe, expect, it } from 'vitest';
import { questionTopicOf } from './topic';

describe('質問の話題（UX-08）', () => {
  it.each([
    ['誰に投票するつもりですか？', 'vote'],
    ['誰がいちばん怪しいと思いますか？', 'suspect'],
    ['役職を持っていますか？', 'role'],
    ['ｃｏしないの？', 'role'],
    ['そう考えた理由を教えてください', 'reason'],
    ['どの占い師が本物だと思いますか？', 'truth'],
    ['占いや霊能の結果を教えてください', 'result'],
    ['占った理由は？', 'divineReason'],
    ['なぜ投票先を変えたの？', 'voteChange'],
    ['どうして意見を変えたんですか', 'opinionChange'],
    ['なんで今さら名乗ったの？', 'lateCo'],
    ['タクさんを庇うのはなぜ？', 'defendReason'],
    ['レンさんとのラインはある？', 'line'],
  ] as const)('「%s」は %s', (text, topic) => {
    expect(questionTopicOf(text)).toBe(topic);
  });
  it('どれにも当たらなければ決めない', () => {
    expect(questionTopicOf('いまどう考えていますか？')).toBeUndefined();
    expect(questionTopicOf('')).toBeUndefined();
  });
});
