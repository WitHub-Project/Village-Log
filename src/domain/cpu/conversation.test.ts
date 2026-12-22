import { describe, expect, it } from 'vitest';
import { P } from '../test-support/builders';
import type { Fact, PlayerId } from '../types';
import { canAsk, conversationOf, EMPTY_CONVERSATION, hearFact, isQuietNow } from './conversation';

const { A, B, C, D } = P;
const talk = (by: PlayerId): Fact => ({ kind: 'talk', day: 1, by, mentions: [] });
const ask = (from: PlayerId, to: PlayerId): Fact => ({
  kind: 'relation',
  day: 1,
  from,
  to,
  type: 'question',
});

describe('その日の会話の流れ（ADR 0024）', () => {
  it('質問された人は、話すまで返事待ちになる', () => {
    const asked = conversationOf([talk(A), ask(A, B)]);
    expect(asked.pending.has(B)).toBe(true);
    expect(canAsk(asked, B)).toBe(false);
    const answered = hearFact(asked, talk(B));
    expect(answered.pending.has(B)).toBe(false);
    expect(canAsk(answered, B)).toBe(true);
    // 1日に2回聞かれた人には、もう聞かない
    const twice = [ask(C, B), talk(B)].reduce(hearFact, answered);
    expect(twice.asked.get(B)).toBe(2);
    expect(canAsk(twice, B)).toBe(false);
  });
  it('黙っているのは、最後に話してからほかの人の発言が約2ラウンド分続いた人だけ', () => {
    const facts = [talk(D), ...[A, B, C, A, B, C].map(talk)];
    const c = conversationOf(facts);
    expect(isQuietNow(c, D, 4)).toBe(false);
    expect(isQuietNow(hearFact(c, talk(A)), D, 4)).toBe(true);
    expect(isQuietNow(hearFact(c, talk(A)), C, 4)).toBe(false);
    expect(isQuietNow(EMPTY_CONVERSATION, D, 4)).toBe(false);
  });
  it('段階が変わっただけでは変わらない（投票から議論に戻っても覚えている）', () => {
    const c = conversationOf([talk(A), ask(A, B)]);
    expect(hearFact(c, { kind: 'phase', day: 1, phase: 'day' })).toBe(c);
    expect(hearFact(c, { kind: 'execute', day: 1, target: C })).toBe(c);
  });
  it('CPU が話したカテゴリを数える', () => {
    expect(conversationOf([], ['chat', 'chat']).categories.get('chat')).toBe(2);
  });
});
