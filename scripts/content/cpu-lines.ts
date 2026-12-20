import { join } from 'node:path';
import { codeOf, type CpuLine, type CpuLinesContent, type CpuLineSet, type CpuSlot, type LineRoleFilter } from '../../src/domain/content';
import type { Converter } from './pipeline';
import { ContentError, readWorkbook, type Workbook } from './xlsx';

/**
 * CPU のセリフ（CNT-04。PLAN 付録B.2）。cpu-lines.v2.xlsx のシート「CPUセリフ」から、セット単位の cpu-lines.v2.json を作る。
 * セットごとに「1カテゴリ・1状況タグ・1使える役職」と「性格×性別でちょうど1文」を検査する。
 */
export const SHEET = 'CPUセリフ';

/** 使える役職の構造化（付録B.2）。 */
export const ROLE_FILTERS: Readonly<Record<string, LineRoleFilter>> = {
  誰でも: {},
  '占い師（本物・騙り）': { actingAs: 'seer' },
  '霊能者（本物・騙り）': { actingAs: 'medium' },
  '騎士（本物・騙り）': { actingAs: 'knight' },
  人狼: { trueRoles: ['werewolf'] },
  '人狼・狂人': { trueRoles: ['werewolf', 'madman'] },
  狂人: { trueRoles: ['madman'] },
  '占い師（騙り）': { actingAs: 'seer', fakeOnly: true },
  占い師以外: { notActingAs: 'seer' },
};

const PLACEHOLDER = /\{([^{}]+)\}/g;

export function convertCpuLines(book: Workbook): {
  content: CpuLinesContent;
  review: { total: number; unreviewed: number };
  summary: Record<string, number>;
} {
  const rows = book.rows(SHEET);
  const sets = new Map<string, { set: Omit<CpuLineSet, 'lines'>; lines: CpuLine[]; roleText: string; first: number }>();
  let unreviewed = 0;
  for (const { row, cells } of rows) {
    const where = `${book.path}#${SHEET}!${row}行`;
    const need = (col: string) => {
      const v = cells[col] ?? '';
      if (!v) throw new ContentError(where, `「${col}」が空`);
      return v;
    };
    const id = need('セリフID');
    const setId = need('セットID');
    if (!id.startsWith(`${setId}-`)) throw new ContentError(where, `セリフID ${id} がセット ${setId} のものでない`);
    const gender = codeOf('lineGender', need('性別'));
    if (!gender) throw new ContentError(where, `知らない性別: ${cells['性別']}`);
    const personality = codeOf('personality', need('性格'));
    if (!personality) throw new ContentError(where, `知らない性格: ${cells['性格']}`);
    const category = codeOf('cpuLineCategory', need('カテゴリ'));
    if (!category) throw new ContentError(where, `知らないカテゴリ: ${cells['カテゴリ']}`);
    const roleText = need('使える役職');
    const roles = ROLE_FILTERS[roleText];
    if (!roles) throw new ContentError(where, `知らない使える役職: ${roleText}`);
    const text = need('本文');
    const slotNames = (cells['差し込み欄'] ?? '').split(/[、,]/).map((s) => s.trim()).filter(Boolean);
    const slots: CpuSlot[] = slotNames.map((s) => {
      const code = codeOf('cpuSlot', s);
      if (!code) throw new ContentError(where, `知らない差し込み欄: ${s}`);
      return code;
    });
    const inText = [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1]!))];
    if (inText.sort().join() !== [...slotNames].sort().join())
      throw new ContentError(where, `本文の差し込み欄（${inText.join('・') || 'なし'}）と「差し込み欄」（${slotNames.join('・') || 'なし'}）が違う`);
    const reviewer = cells['監修者'] ?? '';
    const approvedAt = cells['承認日'] ?? '';
    if (!reviewer || !approvedAt) unreviewed++;
    const line: CpuLine = {
      id,
      personality,
      gender,
      text,
      slots,
      version: need('版'),
      ...(reviewer ? { reviewer } : {}),
      ...(approvedAt ? { approvedAt } : {}),
    };
    const situationTag = need('状況タグ');
    const existing = sets.get(setId);
    if (!existing) {
      sets.set(setId, { set: { id: setId, category, situationTag, roles }, lines: [line], roleText, first: row });
      continue;
    }
    const s = existing.set;
    if (s.category !== category || s.situationTag !== situationTag || existing.roleText !== roleText)
      throw new ContentError(where, `セット ${setId} のカテゴリ・状況タグ・使える役職が ${existing.first} 行目と違う`);
    existing.lines.push(line);
  }
  // 性格×性別でちょうど1文（兼用1文か、男性と女性の1文ずつ）
  for (const [setId, { lines, first }] of sets) {
    const byPersonality = new Map<string, string[]>();
    for (const l of lines) byPersonality.set(l.personality, [...(byPersonality.get(l.personality) ?? []), l.gender]);
    for (const [p, genders] of byPersonality) {
      const ok = (genders.length === 1 && genders[0] === 'any') || (genders.length === 2 && genders.includes('male') && genders.includes('female'));
      if (!ok) throw new ContentError(`${book.path}#${SHEET}!${first}行`, `セット ${setId} の ${p} が ${genders.join('・')}（兼用1文か男女1文ずつ）`);
    }
  }
  const out: CpuLineSet[] = [...sets.values()].map(({ set, lines }) => ({ ...set, lines }));
  return {
    content: { kind: 'cpuLines', schemaVersion: 1, contentVersion: '2.0.0', draft: true, sets: out },
    review: { total: rows.length, unreviewed },
    summary: { セット: out.length, 文: rows.length },
  };
}

export const cpuLinesConverter: Converter<'cpuLines'> = {
  kind: 'cpuLines',
  file: 'cpu-lines.v2.json',
  build: async (root) => convertCpuLines(await readWorkbook(join(root, 'content-src/cpu-lines.v2.xlsx'))),
};
