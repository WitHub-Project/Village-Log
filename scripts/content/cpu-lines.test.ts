import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseContent } from '../../src/app/content/schema';
import type { CpuLinesContent } from '../../src/domain/content';
import { convertCpuLines, SHEET } from './cpu-lines';
import { readWorkbook, type SheetRow, type Workbook } from './xlsx';

const root = resolve(import.meta.dirname, '../..');
let content: CpuLinesContent;
beforeAll(async () => {
  content = convertCpuLines(await readWorkbook(resolve(root, 'content-src/cpu-lines.v2.xlsx'))).content;
});

describe('CPU のセリフ（付録B.2）', () => {
  it('300セット・1,480文で、スキーマに合う', () => {
    expect(content.sets).toHaveLength(300);
    expect(content.sets.flatMap((s) => s.lines)).toHaveLength(1480);
    expect(parseContent('cpuLines', content).ok).toBe(true);
  });
  it('性格×性別の文の数（シート「集計」と同じ）', () => {
    const count = new Map<string, number>();
    for (const l of content.sets.flatMap((s) => s.lines)) count.set(`${l.personality}:${l.gender}`, (count.get(`${l.personality}:${l.gender}`) ?? 0) + 1);
    expect(Object.fromEntries(count)).toEqual({
      'calm:any': 300,
      'bold:any': 57,
      'bold:male': 243,
      'bold:female': 243,
      'careful:any': 300,
      'chatty:any': 263,
      'chatty:male': 37,
      'chatty:female': 37,
    });
  });
  it('使える役職の構造化', () => {
    const lines = (pred: (s: CpuLinesContent['sets'][number]) => boolean) =>
      content.sets.filter(pred).reduce((n, s) => n + s.lines.length, 0);
    expect(lines((s) => Object.keys(s.roles).length === 0)).toBe(1228);
    expect(lines((s) => s.roles.actingAs === 'seer' && !s.roles.fakeOnly)).toBe(112);
    expect(lines((s) => s.roles.actingAs === 'seer' && s.roles.fakeOnly === true)).toBe(5);
    expect(lines((s) => s.roles.notActingAs === 'seer')).toBe(5);
    expect(lines((s) => s.roles.trueRoles?.join() === 'werewolf,madman')).toBe(20);
  });
  it('カテゴリは24種で、差し込み欄は本文と一致する', () => {
    expect(new Set(content.sets.map((s) => s.category)).size).toBe(24);
    const slots = new Map<string, number>();
    for (const l of content.sets.flatMap((s) => s.lines)) for (const s of l.slots) slots.set(s, (slots.get(s) ?? 0) + 1);
    expect(Object.fromEntries(slots)).toEqual({ target: 767, target2: 142, count: 15, color: 14, role: 11, target3: 5 });
  });
});

describe('誤りは行番号つきで止める', () => {
  const header = ['セリフID', '性別', '性格', '本文', 'カテゴリ', '状況タグ', '使える役職', 'セットID', '差し込み欄', '版', '監修者', '承認日'];
  const book = (...rows: string[][]): Workbook => ({
    path: 'x.xlsx',
    sheetNames: () => [SHEET],
    table: () => [header, ...rows],
    rows: (): SheetRow[] => rows.map((r, i) => ({ row: i + 2, cells: Object.fromEntries(header.map((h, j) => [h, r[j] ?? ''])) })),
  });
  const ok = ['L-001-A', '兼用', '穏やか', '{対象}さん、よろしく', '朝の反応', '初日の始まり', '誰でも', 'L-001', '対象', 'v1', '', ''];
  const set = (i: number, v: string) => ok.map((x, j) => (j === i ? v : x));
  it('正しい1行は通る', () => {
    expect(convertCpuLines(book(ok)).content.sets).toHaveLength(1);
  });
  it.each([
    ['性別', set(1, '中性'), '2行: 知らない性別'],
    ['性格', set(2, '内気'), '2行: 知らない性格'],
    ['カテゴリ', set(4, '挨拶'), '2行: 知らないカテゴリ'],
    ['使える役職', set(6, '妖狐'), '2行: 知らない使える役職'],
    ['差し込み欄', set(8, '相手'), '2行: 知らない差し込み欄'],
    ['本文と差し込み欄', set(8, ''), '2行: 本文の差し込み欄'],
    ['空の本文', set(3, ''), '2行: 「本文」が空'],
    ['セットの違い', set(7, 'L-002'), '2行: セリフID'],
  ])('%s', (_name, row, message) => {
    expect(() => convertCpuLines(book(row))).toThrow(message);
  });
  it('同じセットでカテゴリが違う', () => {
    const second = ['L-001-B', '兼用', '強気', '{対象}、よろしく', '疑い', '初日の始まり', '誰でも', 'L-001', '対象', 'v1', '', ''];
    expect(() => convertCpuLines(book(ok, second))).toThrow('3行: セット L-001');
  });
  it('性格×性別でちょうど1文', () => {
    const dup = ['L-001-B', '兼用', '穏やか', '{対象}さん、よろしくね', '朝の反応', '初日の始まり', '誰でも', 'L-001', '対象', 'v1', '', ''];
    expect(() => convertCpuLines(book(ok, dup))).toThrow('兼用1文か男女1文ずつ');
    const male = ['L-001-C-M', '男性', '強気', '{対象}、よろしく', '朝の反応', '初日の始まり', '誰でも', 'L-001', '対象', 'v2', '', ''];
    expect(() => convertCpuLines(book(ok, male))).toThrow('兼用1文か男女1文ずつ');
  });
});
