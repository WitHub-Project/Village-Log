/**
 * 配信データの元（content-src/*.xlsx）の種を作る（CNT-07〜09）。初回だけ使い、以後は xlsx を正にして手で直す。
 * 既にあるファイルは --force がなければ上書きしない。
 *
 *   pnpm content:seed regulations
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import writeXlsxFile from 'write-excel-file/node';
import { CHARACTER_HEADER, CHARACTER_ROWS, CHARACTER_SHEET } from './seed/characters';
import { DICTIONARY_HEADER, DICTIONARY_ROWS, DICTIONARY_SHEET } from './seed/dictionaries';
import { REGULATION_HEADER, REGULATION_ROWS, REGULATION_SHEET } from './seed/regulations';
import {
  CONTRADICTION_HEADER,
  CONTRADICTION_ROWS,
  FEATURE_HEADER,
  FEATURE_ROWS,
  RULES_SHEETS,
  VALUE_HEADER,
  VALUE_ROWS,
} from './seed/rules';

type Table = readonly (readonly (string | number)[])[];
const SEEDS: Readonly<Record<string, { file: string; sheets: readonly { name: string; rows: Table }[] }>> = {
  regulations: {
    file: 'content-src/regulations.xlsx',
    sheets: [{ name: REGULATION_SHEET, rows: [REGULATION_HEADER, ...REGULATION_ROWS] }],
  },
  characters: {
    file: 'content-src/characters.xlsx',
    sheets: [{ name: CHARACTER_SHEET, rows: [CHARACTER_HEADER, ...CHARACTER_ROWS] }],
  },
  dictionaries: {
    file: 'content-src/dictionaries.xlsx',
    sheets: [{ name: DICTIONARY_SHEET, rows: [DICTIONARY_HEADER, ...DICTIONARY_ROWS] }],
  },
  rules: {
    file: 'content-src/rules.xlsx',
    sheets: [
      { name: RULES_SHEETS.contradictions, rows: [CONTRADICTION_HEADER, ...CONTRADICTION_ROWS] },
      { name: RULES_SHEETS.features, rows: [FEATURE_HEADER, ...FEATURE_ROWS] },
      { name: RULES_SHEETS.values, rows: [VALUE_HEADER, ...VALUE_ROWS] },
    ],
  },
};

const [name] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const seed = name ? SEEDS[name] : undefined;
if (!seed) {
  console.error(`種の名前: ${Object.keys(SEEDS).join('・')}`);
  process.exit(1);
}
const out = resolve(import.meta.dirname, '../..', seed.file);
if (existsSync(out) && !process.argv.includes('--force')) {
  console.error(`${seed.file} は既にある（上書きするなら --force）`);
  process.exit(1);
}
await writeXlsxFile(
  seed.sheets.map((s) => ({ sheet: s.name, data: s.rows.map((r) => r.map((value) => ({ value }))) })),
).toFile(out);
console.info(`${seed.file} を作った`);
