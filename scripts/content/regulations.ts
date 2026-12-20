import { join } from 'node:path';
import type { RegulationPreset, RegulationsContent } from '../../src/domain/content';
import { validateRegulation } from '../../src/domain/rules/regulation';
import { roleCounts, type FirstNightSeer, type RunoffTie } from '../../src/domain/types';
import type { Converter } from './pipeline';
import { REGULATION_SHEET } from './seed/regulations';
import { ContentError, readWorkbook, type Workbook } from './xlsx';

/** レギュレーションのプリセット（CNT-07。仕様 6.2・11.2）。content-src/regulations.xlsx のシート「プリセット」から作る。 */

const FIRST_NIGHT_SEER: Readonly<Record<string, FirstNightSeer>> = { なし: 'none', 白通知: 'random-white', 自由: 'free' };
const RUNOFF_TIE: Readonly<Record<string, RunoffTie>> = { 処刑なし: 'none', 抽選: 'random' };
const YES_NO: Readonly<Record<string, boolean>> = { はい: true, いいえ: false, あり: true, なし: false, 可: true, 不可: false };

function pick<T>(where: string, table: Readonly<Record<string, T>>, text: string): T {
  if (!Object.hasOwn(table, text)) throw new ContentError(where, `知らない値: 「${text}」（${Object.keys(table).join('・')}）`);
  return table[text]!;
}

function count(where: string, text: string): number {
  const n = Number(text);
  if (text === '' || !Number.isInteger(n) || n < 0) throw new ContentError(where, `人数が読めない: 「${text}」`);
  return n;
}

export function convertRegulations(book: Workbook): { content: RegulationsContent; summary: Record<string, number> } {
  const presets: RegulationPreset[] = [];
  const defaults: string[] = [];
  for (const { row, cells } of book.rows(REGULATION_SHEET)) {
    const where = `${book.path}#${REGULATION_SHEET}!${row}行`;
    const c = (key: string) => cells[key] ?? '';
    const preset: RegulationPreset = {
      id: c('id'),
      name: c('名前'),
      roles: roleCounts({
        werewolf: count(where, c('人狼')),
        seer: count(where, c('占い師')),
        medium: count(where, c('霊能者')),
        knight: count(where, c('騎士')),
        madman: count(where, c('狂人')),
        villager: count(where, c('村人')),
      }),
      firstNightSeer: pick(where, FIRST_NIGHT_SEER, c('初日占い')),
      firstNightAttack: pick(where, YES_NO, c('初日襲撃')),
      consecutiveGuard: pick(where, YES_NO, c('連続ガード')),
      runoffTie: pick(where, RUNOFF_TIE, c('決選の同数')),
      villagersNeverLie: pick(where, YES_NO, c('村人は騙らない')),
      solo: pick(where, YES_NO, c('ソロ')),
      draft: pick(where, YES_NO, c('仮案')),
    };
    const errors = validateRegulation(preset);
    if (errors.length) throw new ContentError(where, `レギュレーションが正しくない: ${errors.join('・')}`);
    if (presets.some((p) => p.id === preset.id)) throw new ContentError(where, `id が重なっている: ${preset.id}`);
    if (c('初期値') !== '') defaults.push(preset.id);
    presets.push(preset);
  }
  if (defaults.length !== 1)
    throw new ContentError(`${book.path}#${REGULATION_SHEET}`, `初期値（○）はちょうど1つ（${defaults.length}個）`);
  return {
    content: {
      kind: 'regulations',
      schemaVersion: 1,
      contentVersion: '1.0.0',
      draft: presets.some((p) => p.draft),
      defaultId: defaults[0]!,
      presets,
    },
    summary: { プリセット: presets.length, 仮案: presets.filter((p) => p.draft).length },
  };
}

export const regulationsConverter: Converter<'regulations'> = {
  kind: 'regulations',
  file: 'regulations.v1.json',
  build: async (root) => convertRegulations(await readWorkbook(join(root, 'content-src/regulations.xlsx'))),
};
