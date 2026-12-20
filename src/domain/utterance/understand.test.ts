import { describe, expect, it } from 'vitest';
import { buildBoard } from '../board/board';
import { P } from '../test-support/builders';
import type { Classification } from './classify';
import { ruleClassifier } from './classify';
import type { NameEntry } from './normalize';
import {
  AUTO_CONFIRM_CONFIDENCE,
  confirmText,
  recordUnderstanding,
  understand,
  understandUtterance,
  type UtteranceInput,
} from './understand';

const names: NameEntry[] = [
  { id: P.A, name: 'アリス', reading: 'ありす' },
  { id: P.B, name: 'ボブ', reading: 'ぼぶ' },
  { id: P.C, name: '健太', reading: 'けんた' },
];
const base: UtteranceInput = { text: '', speaker: P.C, day: 2, names };
const cls = (category: Classification['category'], confidence: number): Classification => ({
  category,
  confidence,
  fallback: false,
  best: category,
});

describe('対象の結びつけ', () => {
  it('文中の名前 → スワイプの相手 → 直前の発言者', () => {
    const u = understand(
      { ...base, text: 'アリスさんが怪しい', swipeTarget: P.B, lastSpeaker: P.B },
      cls('suspect', 0.95),
    );
    expect(u).toMatchObject({ category: 'suspect', target: P.A, targetFrom: 'text', mentions: [P.A] });
    expect(
      understand(
        { ...base, text: 'その人が怪しい', swipeTarget: P.B, lastSpeaker: P.A },
        cls('suspect', 0.95),
      ),
    ).toMatchObject({ target: P.B, targetFrom: 'swipe' });
    expect(
      understand({ ...base, text: 'あなたが怪しい', lastSpeaker: P.A }, cls('suspect', 0.95)),
    ).toMatchObject({ target: P.A, targetFrom: 'lastSpeaker' });
  });
  it('自分は対象にしない・対象を取らない分類には付けない', () => {
    expect(
      understand({ ...base, text: '怪しい', swipeTarget: P.C, lastSpeaker: P.C }, cls('suspect', 0.95))
        .target,
    ).toBeUndefined();
    expect(understand({ ...base, text: 'アリスさん、おはよう' }, cls('chat', 0.9)).target).toBeUndefined();
  });
  it('名前もスワイプもない質問は「みんなへの質問」（直前の発言者に結びつけない）', () => {
    const u = understand({ ...base, text: 'みんなはどう思う？', lastSpeaker: P.A }, cls('question', 0.95));
    expect(u.target).toBeUndefined();
    expect(u.facts.some((f) => f.fact.kind === 'relation')).toBe(false);
  });
});

describe('事実への変換と確定', () => {
  it('確信度0.9以上の relation は確定、未満は確認待ちで確認文を出す', () => {
    const sure = understand({ ...base, text: 'アリスさんが怪しい' }, cls('suspect', AUTO_CONFIRM_CONFIDENCE));
    expect(sure.facts.find((f) => f.fact.kind === 'relation')).toEqual({
      fact: { kind: 'relation', day: 2, from: P.C, to: P.A, type: 'suspect' },
      confidence: 0.9,
      status: 'confirmed',
    });
    expect(sure.confirm).toBeUndefined();
    const unsure = understand({ ...base, text: 'アリスさんかな' }, cls('suspect', 0.6));
    expect(unsure.facts.find((f) => f.fact.kind === 'relation')?.status).toBe('pending');
    expect(unsure.confirm).toEqual({
      type: 'suspect',
      target: P.A,
      template: 'これは{対象}さんへの疑いですか？',
    });
    expect(confirmText(unsure.confirm!, () => 'アリス')).toBe('これはアリスさんへの疑いですか？');
  });
  it('発言したこと（talk）と言及は常に確定', () => {
    const u = understand({ ...base, text: 'アリスさんとボブさんの話を聞きたい' }, cls('chat', 0.3));
    expect(u.facts[0]).toEqual({
      fact: { kind: 'talk', day: 2, by: P.C, mentions: [P.A, P.B] },
      confidence: 1,
      status: 'confirmed',
    });
  });
  it('宣言が取れたら宣言を優先（確信度0.95で確定）', () => {
    const u = understand({ ...base, text: '占い師です。アリスさんは黒でした' }, cls('chat', 0.2));
    expect(u.category).toBe('co');
    expect(u.facts.map((f) => [f.fact.kind, f.status])).toEqual([
      ['talk', 'confirmed'],
      ['co', 'confirmed'],
      ['divine', 'confirmed'],
    ]);
  });
  it('型では取れないが分類で宣言とわかったもの（非 CO・撤回・投票先・護衛先）', () => {
    const kinds = (text: string, c: Classification, extra: Partial<UtteranceInput> = {}) =>
      understand({ ...base, text, ...extra }, c)
        .facts.slice(1)
        .map((f) => [f.fact.kind, f.status]);
    expect(kinds('わたしは何もないよ', cls('nonCo', 0.7))).toEqual([['nonCo', 'pending']]);
    expect(kinds('さっきのはなしで', cls('coWithdraw', 0.95))).toEqual([['coWithdraw', 'confirmed']]);
    expect(kinds('この人で', cls('voteDeclare', 0.6), { swipeTarget: P.A })).toEqual([
      ['voteDeclare', 'pending'],
    ]);
    expect(kinds('昨日はここ', cls('guardReport', 0.6), { swipeTarget: P.B })).toEqual([
      ['guardClaim', 'pending'],
    ]);
    expect(kinds('投票は', cls('voteDeclare', 0.6))).toEqual([]);
  });
});

describe('分類器を通した理解とログへの記録', () => {
  it('宣言が取れなければ分類器に回す', async () => {
    const u = await understandUtterance({ ...base, text: 'ボブさんが怪しいです' }, ruleClassifier());
    expect(u).toMatchObject({ category: 'suspect', target: P.B });
    const d = await understandUtterance({ ...base, text: 'ボブさんに投票します' }, ruleClassifier());
    expect(d.declarations).toHaveLength(1);
  });
  it('確定した事実だけが盤面に入る', async () => {
    const u = await understandUtterance({ ...base, text: 'ボブさんかも' }, ruleClassifier());
    const sure = await understandUtterance({ ...base, text: 'アリスさんに投票します' }, ruleClassifier());
    let log = recordUnderstanding([], u, { at: 1, sourceUtteranceId: 'u1' }).log;
    const r = recordUnderstanding(log, sure, { at: 2 });
    log = r.log;
    expect(r.entries.every((e) => e.confidence !== undefined)).toBe(true);
    expect(log[0]).toMatchObject({ sourceUtteranceId: 'u1', status: 'confirmed' });
    const board = buildBoard([P.A, P.B, P.C], log);
    expect(board.declarations).toEqual([expect.objectContaining({ by: P.C, target: P.A })]);
  });
});
