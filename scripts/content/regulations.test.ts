import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseContent } from '../../src/app/content/schema';
import { validateRegulation } from '../../src/domain/rules/regulation';
import { totalPlayers } from '../../src/domain/types';
import { convertRegulations } from './regulations';
import { REGULATION_HEADER, REGULATION_SHEET } from './seed/regulations';
import { readWorkbook, type Workbook } from './xlsx';

const root = resolve(import.meta.dirname, '../..');

describe('レギュレーションのプリセット（CNT-07）', () => {
  it('regulations.xlsx から作り、全プリセットが RULE-01 の検証を通る', async () => {
    const { content } = convertRegulations(await readWorkbook(resolve(root, 'content-src/regulations.xlsx')));
    expect(parseContent('regulations', content).ok).toBe(true);
    for (const p of content.presets) expect(validateRegulation(p), p.id).toEqual([]);
    expect(content.presets.filter((p) => p.solo).map((p) => totalPlayers(p.roles))).toEqual([5, 6, 7, 8, 9, 10, 11, 12]);
    expect(content.defaultId).toBe('v9');
    const nine = content.presets.find((p) => p.id === 'v9')!;
    expect(nine.roles).toEqual({ villager: 3, seer: 1, medium: 1, knight: 1, werewolf: 2, madman: 1 });
    expect(nine.draft).toBe(false);
    const twelve = content.presets.find((p) => p.id === 'v12')!;
    expect(twelve.roles).toMatchObject({ werewolf: 3, villager: 5 });
    expect(twelve.draft).toBe(false);
    const fifteen = content.presets.find((p) => p.id === 'v15')!;
    expect(fifteen).toMatchObject({ solo: false, draft: true });
    expect(content.presets.filter((p) => !['v9', 'v12'].includes(p.id)).every((p) => p.draft)).toBe(true);
    expect(content.draft).toBe(true);
  });
  it('知らない値・正しくない構成・初期値の数は、行番号つきで止める', () => {
    const book = (rows: (string | number)[][]): Workbook => {
      const table = [REGULATION_HEADER as readonly string[], ...rows].map((r) => r.map(String));
      return {
        path: 'x.xlsx',
        sheetNames: () => [REGULATION_SHEET],
        table: () => table,
        rows: () => table.slice(1).map((cells, i) => ({ row: i + 2, cells: Object.fromEntries(table[0]!.map((h, j) => [h, cells[j] ?? ''])) })),
      };
    };
    const ok = ['v9', '9人村', 2, 1, 1, 1, 1, 3, '白通知', 'なし', '不可', '処刑なし', 'はい', 'はい', 'いいえ', '○'];
    expect(convertRegulations(book([ok])).content.presets).toHaveLength(1);
    expect(() => convertRegulations(book([ok.map((v, i) => (i === 8 ? '毎晩' : v))]))).toThrow('2行: 知らない値: 「毎晩」');
    expect(() => convertRegulations(book([ok.map((v, i) => (i === 2 ? 5 : i === 7 ? 0 : v))]))).toThrow('人狼が人間以上');
    expect(() => convertRegulations(book([ok.map((v, i) => (i === 15 ? '' : v))]))).toThrow('初期値');
    expect(() => convertRegulations(book([ok, ok]))).toThrow('id が重なっている');
    expect(() => convertRegulations(book([ok.map((v, i) => (i === 3 ? 'x' : v))]))).toThrow('人数が読めない');
  });
});
