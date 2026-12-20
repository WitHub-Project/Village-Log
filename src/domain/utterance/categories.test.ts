import { describe, expect, it } from 'vitest';
import cpuLines from '../../../content/cpu-lines.v2.json';
import { UTTERANCE_CATEGORIES, type CpuLineCategory } from '../content';
import {
  CATEGORY_DEFAULTS,
  groupOf,
  TAG_OVERRIDES,
  UTTERANCE_GROUPS,
  utteranceCategoryOf,
} from './categories';

const sets = cpuLines.sets as readonly { id: string; category: CpuLineCategory; situationTag: string }[];

describe('発言の分類（仕様 5.2）', () => {
  it('5群・22種で、どの分類もちょうど1つの群に入る', () => {
    const all = Object.values(UTTERANCE_GROUPS).flat();
    expect(all).toHaveLength(22);
    expect(new Set(all)).toEqual(new Set(UTTERANCE_CATEGORIES));
    expect(Object.fromEntries(Object.entries(UTTERANCE_GROUPS).map(([g, l]) => [g, l.length]))).toEqual({
      declaration: 7,
      interpersonal: 6,
      progress: 3,
      analysis: 3,
      other: 3,
    });
    expect(groupOf('suspect')).toBe('interpersonal');
    expect(groupOf('chat')).toBe('other');
  });
});

describe('セリフのカテゴリとの対応（GAP-08）', () => {
  it('全300セットに対応先がある', () => {
    expect(sets).toHaveLength(300);
    for (const s of sets)
      expect(UTTERANCE_CATEGORIES).toContain(utteranceCategoryOf(s.category, s.situationTag));
  });
  it('上書きの状況タグは、どれも実際のセットにある', () => {
    const tags = new Set(sets.map((s) => s.situationTag));
    for (const tag of Object.keys(TAG_OVERRIDES)) expect(tags, tag).toContain(tag);
  });
  it('例: CO 撤回・霊能結果・朝の反応・勝敗', () => {
    const of = (tag: string) => {
      const s = sets.find((x) => x.situationTag === tag)!;
      return utteranceCategoryOf(s.category, s.situationTag);
    };
    expect(of('CO撤回')).toBe('coWithdraw');
    expect(of('霊能白')).toBe('mediumReport');
    expect(of('占い黒（通常）')).toBe('divineReport');
    expect(of('通常の投票宣言')).toBe('voteDeclare');
    expect(CATEGORY_DEFAULTS.morningReaction).toBe('chat');
    expect(CATEGORY_DEFAULTS.gameEnd).toBe('chat');
  });
  it('どの分類のセリフがいくつあるか（宣言群がすべてある）', () => {
    const used = new Set(sets.map((s) => utteranceCategoryOf(s.category, s.situationTag)));
    for (const c of UTTERANCE_GROUPS.declaration) expect(used, c).toContain(c);
  });
});
