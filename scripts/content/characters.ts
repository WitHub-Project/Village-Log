import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { codeOf, type Character, type CharactersContent, type PersonalityParams } from '../../src/domain/content';
import table from '../assets/crop-table.json';
import { portraitPath } from '../assets/characters';
import { convertPersonalities } from './personalities';
import type { Converter } from './pipeline';
import { CHARACTER_SHEET } from './seed/characters';
import { ContentError, readWorkbook, type Workbook } from './xlsx';

/**
 * キャラクター名簿（CNT-06。PLAN §2.3）。content-src/characters.xlsx から作る。
 * 色は性格の色（personalities）、肖像は pnpm assets:characters が切り出した public/characters/ の画像。
 */
export function convertCharacters(
  book: Workbook,
  personalities: readonly PersonalityParams[],
  hasFile: (publicPath: string) => boolean = () => true,
): { content: CharactersContent; summary: Record<string, number> } {
  const characters: Character[] = [];
  const [small, large] = table.sizes as [number, number];
  for (const { row, cells } of book.rows(CHARACTER_SHEET)) {
    const where = `${book.path}#${CHARACTER_SHEET}!${row}行`;
    const id = cells.id ?? '';
    if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new ContentError(where, `id の形が違う: 「${id}」`);
    if (characters.some((c) => c.id === id)) throw new ContentError(where, `id が重なっている: ${id}`);
    const gender = codeOf('gender', cells['性別'] ?? '');
    if (!gender) throw new ContentError(where, `知らない性別: 「${cells['性別']}」`);
    const personality = codeOf('personality', cells['性格'] ?? '');
    if (!personality) throw new ContentError(where, `知らない性格: 「${cells['性格']}」`);
    const color = personalities.find((p) => p.id === personality)?.color;
    if (!color) throw new ContentError(where, `性格 ${personality} の色がない`);
    for (const key of ['表示名', 'ローマ字', '副題']) if (!cells[key]) throw new ContentError(where, `${key}が空`);
    const portrait = { small: portraitPath(id, small), large: portraitPath(id, large) };
    for (const p of Object.values(portrait))
      if (!hasFile(p)) throw new ContentError(where, `肖像 public/${p} がない（pnpm assets:characters で作る）`);
    characters.push({
      id,
      name: cells['表示名']!,
      romaji: cells['ローマ字']!,
      gender,
      personality,
      subtitle: cells['副題']!,
      portrait,
      color,
    });
  }
  return {
    content: { kind: 'characters', schemaVersion: 1, contentVersion: '1.0.0', draft: true, characters },
    summary: { キャラクター: characters.length },
  };
}

export const charactersConverter: Converter<'characters'> = {
  kind: 'characters',
  file: 'characters.v1.json',
  build: async (root) => {
    const personalities = convertPersonalities(await readWorkbook(join(root, 'content-src/cpu-lines.v2.xlsx'))).content
      .personalities;
    return convertCharacters(await readWorkbook(join(root, 'content-src/characters.xlsx')), personalities, (p) =>
      existsSync(join(root, 'public', p)),
    );
  },
};
