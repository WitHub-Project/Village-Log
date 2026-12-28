import { resolve } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { parseContent } from '../../src/app/content/schema';
import { checkTable } from '../assets/characters';
import table from '../assets/crop-table.json';
import { charactersConverter, convertCharacters } from './characters';
import { CHARACTER_HEADER, CHARACTER_SHEET } from './seed/characters';
import type { Workbook } from './xlsx';

const root = resolve(import.meta.dirname, '../..');

describe('キャラクター名簿と肖像（CNT-06）', () => {
  it('12名（男女6名ずつ、性格は穏やか3・強気3・慎重4・おしゃべり2）', async () => {
    const { content } = await charactersConverter.build(root);
    expect(parseContent('characters', content).ok).toBe(true);
    const cs = content.characters;
    expect(cs).toHaveLength(12);
    expect(cs.filter((c) => c.gender === 'male')).toHaveLength(6);
    expect(cs.filter((c) => c.gender === 'female')).toHaveLength(6);
    const by = (p: string) => cs.filter((c) => c.personality === p).map((c) => c.name);
    expect(by('calm')).toEqual(['ヤマト', 'ハル', 'ヒナ']);
    expect(by('bold')).toEqual(['レン', 'ガク', 'ルイ']);
    expect(by('careful')).toEqual(['ソウ', 'ケイ', 'ミオ', 'サヤ']);
    expect(by('chatty')).toEqual(['ユウマ', 'アリス']);
    // 色は性格の色
    expect(new Set(cs.filter((c) => c.personality === 'calm').map((c) => c.color)).size).toBe(1);
  });

  it('肖像は 256px と 512px の WebP で、切り出しの表は元画像に収まる', async () => {
    expect(checkTable(table)).toEqual([]);
    const { content } = await charactersConverter.build(root);
    for (const c of content.characters) {
      const small = await sharp(resolve(root, 'public', c.portrait.small)).metadata();
      const large = await sharp(resolve(root, 'public', c.portrait.large)).metadata();
      expect([small.format, small.width, small.height]).toEqual(['webp', 256, 256]);
      expect([large.format, large.width, large.height]).toEqual(['webp', 512, 512]);
    }
    expect(checkTable({ ...table, cards: [...table.cards, { id: 'x', left: 2600, top: 0 }] })).toEqual([
      'x が元画像からはみ出す',
    ]);
    expect(checkTable({ ...table, cards: [table.cards[0]!, table.cards[0]!] })).toEqual(['taku が重なっている']);
  });

  it('知らない値・肖像の欠け・重なりは止める', () => {
    const book = (rows: string[][]): Workbook => {
      const t = [[...CHARACTER_HEADER], ...rows];
      return {
        path: 'x.xlsx',
        sheetNames: () => [CHARACTER_SHEET],
        table: () => t,
        rows: () => rows.map((cells, i) => ({ row: i + 2, cells: Object.fromEntries(t[0]!.map((h, j) => [h, cells[j] ?? ''])) })),
      };
    };
    const ps = [{ id: 'calm', color: '#4cc38a' }] as never;
    const ok = ['taku', 'タク', 'Taku', '男性', '穏やか', 'Gentle'];
    expect(convertCharacters(book([ok]), ps).content.characters[0]!.color).toBe('#4cc38a');
    expect(() => convertCharacters(book([ok.map((v, i) => (i === 3 ? '不明' : v))]), ps)).toThrow('知らない性別');
    expect(() => convertCharacters(book([ok.map((v, i) => (i === 4 ? '内気' : v))]), ps)).toThrow('知らない性格');
    expect(() => convertCharacters(book([ok.map((v, i) => (i === 4 ? '強気' : v))]), ps)).toThrow('色がない');
    expect(() => convertCharacters(book([ok.map((v, i) => (i === 0 ? 'Taku' : v))]), ps)).toThrow('id の形');
    expect(() => convertCharacters(book([ok, ok]), ps)).toThrow('重なっている');
    expect(() => convertCharacters(book([ok.map((v, i) => (i === 5 ? '' : v))]), ps)).toThrow('副題が空');
    expect(() => convertCharacters(book([ok]), ps, () => false)).toThrow('肖像');
  });
});
