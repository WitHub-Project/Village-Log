import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseContent } from '../../src/app/content/schema';
import { P } from '../../src/domain/test-support/builders';
import type { Role } from '../../src/domain/types';
import { extractDeclarations } from '../../src/domain/utterance/extract';
import { canonical, compileDictionary, type NameEntry } from '../../src/domain/utterance/normalize';
import { convertDictionaries } from './dictionaries';
import { DICTIONARY_HEADER, DICTIONARY_SHEET } from './seed/dictionaries';
import { readWorkbook, type Workbook } from './xlsx';

const root = resolve(import.meta.dirname, '../..');
const load = async () => convertDictionaries(await readWorkbook(resolve(root, 'content-src/dictionaries.xlsx'))).content;

describe('言い換え辞書（CNT-09）', () => {
  it('dictionaries.xlsx から作り、仕様の例をそろえる', async () => {
    const content = await load();
    expect(parseContent('dictionaries', content).ok).toBe(true);
    expect(content.draft).toBe(true);
    const dict = compileDictionary(content.entries);
    expect(canonical('占いは2人', dict)).toBe(canonical('占い師は2人', dict));
    expect(canonical('人外っぽい', dict)).toContain('人狼陣営');
    expect(canonical('黒出しされた', dict)).toContain('黒判定');
    // そろえた表記は崩れない
    expect(canonical('人狼陣営の数', dict)).toContain('人狼陣営');
    expect(canonical('占い師です', dict)).toBe(canonical('占い師です', compileDictionary([])));
    // ふつうの言葉は変わらない
    for (const text of ['言わないと分からない', '白いね', '占った結果']) expect(canonical(text, dict)).toBe(canonical(text, compileDictionary([])));
  });

  it('配信する辞書で、宣言の抽出が今までどおり動く', async () => {
    const dictionary = compileDictionary((await load()).entries);
    const names: NameEntry[] = [
      { id: P.A, name: 'アリス', reading: 'ありす' },
      { id: P.B, name: 'ユウマ', reading: 'ゆうま' },
    ];
    const run = (text: string, claimedRole?: Role) =>
      extractDeclarations(text, { speaker: P.H, day: 2, names, dictionary, ...(claimedRole ? { claimedRole } : {}) }).map((d) =>
        d.fact.kind === 'co' ? `co:${d.fact.role}` : d.fact.kind === 'divine' || d.fact.kind === 'medium' ? `${d.fact.kind}:${d.fact.result}` : d.fact.kind,
      );
    expect(run('占いCOします')).toEqual(['co:seer']);
    expect(run('うらないしです')).toEqual(['co:seer']);
    expect(run('霊能COです')).toEqual(['co:medium']);
    expect(run('狩人です')).toEqual(['co:knight']);
    expect(run('カミングアウトします、占い師です')).toContain('co:seer');
    expect(run('アリスさん黒出しです', 'seer')).toEqual(['divine:black']);
    expect(run('ユウマさんは人間判定でした', 'seer')).toEqual(['divine:white']);
    expect(run('ユウマさんに投票します')).toEqual(['voteDeclare']);
  });

  it('知らない種類・空・重なり・連鎖・短いひらがなは止める', () => {
    const book = (rows: string[][]): Workbook => {
      const table = [[...DICTIONARY_HEADER], ...rows];
      return {
        path: 'x.xlsx',
        sheetNames: () => [DICTIONARY_SHEET],
        table: () => table,
        rows: () => rows.map((cells, i) => ({ row: i + 2, cells: Object.fromEntries(table[0]!.map((h, j) => [h, cells[j] ?? ''])) })),
      };
    };
    expect(convertDictionaries(book([['役職', '占い', '占い師', '']])).content.entries).toHaveLength(1);
    expect(() => convertDictionaries(book([['方言', '占い', '占い師', '']]))).toThrow('知らない種類');
    expect(() => convertDictionaries(book([['役職', '', '占い師', '']]))).toThrow('空');
    expect(() => convertDictionaries(book([['役職', '占い', '', '']]))).toThrow('空');
    expect(() => convertDictionaries(book([['役職', '占い', '占い師', ''], ['役職', 'うらない・占い', '占い師', '']]))).toThrow('2行目にもある');
    expect(() => convertDictionaries(book([['役職', '占い師', '占い師', '']]))).toThrow('同じ');
    expect(() => convertDictionaries(book([['役職', '占い', '占い師', ''], ['言い換え', '占い師', 'うらないし', '']]))).toThrow('そろえた表記なので');
    expect(() => convertDictionaries(book([['白黒', 'しろ', '白', '']]))).toThrow('短いひらがな');
  });
});
