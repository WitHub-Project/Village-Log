import { join } from 'node:path';
import type { DictionariesContent, DictionaryEntry, DictionaryKind } from '../../src/domain/content';
import { normalize } from '../../src/domain/utterance/normalize';
import type { Converter } from './pipeline';
import { DICTIONARY_SHEET } from './seed/dictionaries';
import { ContentError, readWorkbook, type Workbook } from './xlsx';

/** 言い換え辞書（CNT-09。仕様 4、設計 7.1）。content-src/dictionaries.xlsx から作る。監修前（draft。REL-03）。 */

const KIND: Readonly<Record<string, DictionaryKind>> = {
  言い換え: 'synonym',
  役職: 'role',
  白黒: 'color',
  投票: 'vote',
  CO: 'co',
};
const FROM = '言い換える前（「・」で区切る）';

export function convertDictionaries(book: Workbook): { content: DictionariesContent; summary: Record<string, number> } {
  const entries: DictionaryEntry[] = [];
  const seen = new Map<string, number>();
  const targets = new Set<string>();
  for (const { row, cells } of book.rows(DICTIONARY_SHEET)) {
    const where = `${book.path}#${DICTIONARY_SHEET}!${row}行`;
    const kindText = cells['種類'] ?? '';
    if (!Object.hasOwn(KIND, kindText))
      throw new ContentError(where, `知らない種類: 「${kindText}」（${Object.keys(KIND).join('・')}）`);
    const to = cells['そろえた表記'] ?? '';
    if (!to) throw new ContentError(where, 'そろえた表記が空');
    const from = (cells[FROM] ?? '')
      .split('・')
      .map((s) => s.trim())
      .filter(Boolean);
    if (from.length === 0) throw new ContentError(where, '言い換える前の表記が空');
    for (const f of from) {
      const key = normalize(f);
      if (key === normalize(to)) throw new ContentError(where, `「${f}」はそろえた表記と同じ`);
      if (/^[\u3041-\u309f]{1,2}$/.test(key))
        throw new ContentError(where, `「${f}」は短いひらがなで、ふつうの言葉の中にも出る`);
      const before = seen.get(key);
      if (before !== undefined) throw new ContentError(where, `「${f}」は${before}行目にもある`);
      seen.set(key, row);
    }
    targets.add(normalize(to));
    entries.push({ kind: KIND[kindText]!, from, to });
  }
  // そろえた表記を、別の行で言い換える前の表記にしない（言い換えが連鎖しないように）
  for (const t of targets) {
    const row = seen.get(t);
    if (row !== undefined)
      throw new ContentError(`${book.path}#${DICTIONARY_SHEET}!${row}行`, `「${t}」はそろえた表記なので、言い換える前に書けない`);
  }
  return {
    content: { kind: 'dictionaries', schemaVersion: 1, contentVersion: '1.0.0', draft: true, entries },
    summary: { 項目: entries.length, 表記: seen.size },
  };
}

export const dictionariesConverter: Converter<'dictionaries'> = {
  kind: 'dictionaries',
  file: 'dictionaries.v1.json',
  build: async (root) => convertDictionaries(await readWorkbook(join(root, 'content-src/dictionaries.xlsx'))),
};
