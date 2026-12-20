import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseContent } from '../../src/app/content/schema';
import { convertAdvices, parseConditions, SHEET } from './advices';
import { readWorkbook, type Workbook } from './xlsx';

const root = resolve(import.meta.dirname, '../..');
const count = <T>(xs: readonly T[], key: (x: T) => string) => {
  const out: Record<string, number> = {};
  for (const x of xs) out[key(x)] = (out[key(x)] ?? 0) + 1;
  return out;
};

describe('発言アドバイス（CNT-03・付録B.1）', () => {
  it('advices.v1.xlsx から 603文・67状況・140場面文を作る', async () => {
    const { content, review } = convertAdvices(await readWorkbook(resolve(root, 'content-src/advices.v1.xlsx')));
    expect(parseContent('advices', content).ok).toBe(true);
    expect(content.advices).toHaveLength(603);
    expect(content.situations).toHaveLength(67);
    expect(content.situations.reduce((n, s) => n + s.scenes.length, 0)).toBe(140);
    expect(review).toEqual({ total: 603, unreviewed: 603 });
    expect(count(content.advices, (a) => a.role)).toEqual({
      all: 279,
      werewolf: 90,
      seer: 63,
      villager: 54,
      madman: 45,
      medium: 36,
      knight: 36,
    });
    expect(count(content.advices, (a) => a.type)).toEqual({ organize: 201, ask: 201, assert: 201 });
    expect(count(content.advices, (a) => a.level)).toEqual({ beginner: 201, common: 201, intermediate: 201 });
    expect(count(content.advices, (a) => a.stage)).toEqual({
      midgame: 189,
      any: 180,
      firstDay: 108,
      morning: 81,
      finalDay: 36,
      beforeRunoff: 9,
    });
    // 使わない条件（付録B.1 の件数）
    expect(
      content.advices.filter((a) => a.conditions.requireSelfRole === 'werewolf' && !a.conditions.hideIfUnfilled),
    ).toHaveLength(76);
    expect(content.advices.filter((a) => a.conditions.hideIfUnfilled)).toHaveLength(50 + 43);
    expect(content.advices.filter((a) => Object.keys(a.conditions).length === 0)).toHaveLength(265);
    // 差し込み欄は59種・305文
    expect(new Set(content.advices.flatMap((a) => a.slots)).size).toBe(59);
    expect(content.advices.filter((a) => a.slots.length > 0)).toHaveLength(305);
    expect(content.advices.filter((a) => a.slots.length > 0 && !a.plainText)).toHaveLength(93);
    // 状況 ID の系統
    expect(new Set(content.situations.map((s) => s.id[0]))).toEqual(new Set(['C', 'V', 'F', 'M', 'K', 'W', 'X']));
  });

  it('使わない条件を構造化する（組み合わせは和）', () => {
    expect(parseConditions('x', '')).toEqual({});
    expect(parseConditions('x', '自分が占い師でないときは使わない／差し込み欄が埋まらないときは表示しない')).toEqual({
      requireSelfRole: 'seer',
      hideIfUnfilled: true,
    });
    expect(parseConditions('x', '人狼・狂人の役職では使わない（W系を使う）')).toEqual({
      excludeSelfRoles: ['werewolf', 'madman'],
    });
    expect(() => parseConditions('x', '雨の日は使わない')).toThrow('知らない使わない条件');
    expect(() => parseConditions('x', '自分が人狼でないときは使わない／自分が狂人でないときは使わない')).toThrow('2つある');
  });

  it('知らない値・食い違い・重なりは行番号つきで止める', async () => {
    const real = await readWorkbook(resolve(root, 'content-src/advices.v1.xlsx'));
    const patched = (edit: (rows: string[][]) => string[][]): Workbook => {
      const table = edit(real.table(SHEET).map((r) => [...r]));
      return {
        path: 'x.xlsx',
        sheetNames: () => [SHEET],
        table: () => table,
        rows: () =>
          table
            .slice(1)
            .map((cells, i) => ({ row: i + 2, cells: Object.fromEntries(table[0]!.map((h, j) => [h, cells[j] ?? ''])) }))
            .filter((r) => Object.values(r.cells).some((v) => v !== '')),
      };
    };
    const col = (name: string) => real.table(SHEET)[0]!.indexOf(name);
    const first = real.table(SHEET).findIndex((r, i) => i > 0 && r.some((v) => v !== ''));
    const setCell = (name: string, value: string) => (t: string[][]) => {
      t[first]![col(name)] = value;
      return t;
    };
    expect(() => convertAdvices(patched(setCell('型', '雑談')))).toThrow('知らない型');
    expect(() => convertAdvices(patched(setCell('状況ID', 'Z01')))).toThrow('状況ID の形');
    expect(() => convertAdvices(patched(setCell('想定場面', '別の場面')))).toThrow('想定場面');
    expect(() => convertAdvices(patched(setCell('本文', '{だれか}さんに聞きましょう')))).toThrow('差し込み欄');
    expect(() => convertAdvices(patched(setCell('状況タグ', 'まったく別のタグ')))).toThrow('タグ');
    expect(() => convertAdvices(patched((t) => [...t, [...t[first]!]]))).toThrow('文ID が重なっている');
    expect(() => convertAdvices(patched((t) => t.filter((_, i) => i !== first)))).toThrow('9 通りのはず');
  });
});
