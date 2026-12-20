import { join } from 'node:path';
import { codeOf, type PersonalitiesContent, type PersonalityParams } from '../../src/domain/content';
import type { Personality } from '../../src/domain/types';
import type { Converter } from './pipeline';
import { ContentError, readWorkbook, type Workbook } from './xlsx';

/**
 * 性格の数値（CNT-05。PLAN 付録B.3）。cpu-lines.v2.xlsx のシート「性格の言い回し」から作る。
 * 文章で書かれた項目（意見の変えやすさ・声・色）は、この表で仮の数値にする（調整の対象。draft）。
 */
export const SHEET = '性格の言い回し';

const OPINION: Readonly<Record<string, number>> = {
  '変えやすい（多数派に合わせやすい）': 0.7,
  変えにくい: 0.2,
  新しい確定情報があれば変える: 0.4,
  '変えやすい（その場の印象で動く）': 0.8,
};
const PITCH: Readonly<Record<string, number>> = { 高め: 1.2, ふつう: 1, やや低め: 0.9, 低め: 0.8 };
const RATE: Readonly<Record<string, number>> = { 速め: 1.15, ふつう: 1, ややゆっくり: 0.92, ゆっくり: 0.85 };
/** 暗い背景で読める色（WCAG AA）。 */
const COLOR: Readonly<Record<string, string>> = { 緑: '#4cc38a', 赤: '#f2626b', 青: '#5b9cf0', 橙: '#f5a04a' };

function percent(where: string, text: string): number {
  const m = /([0-9.]+)\s*%/.exec(text) ?? /（([0-9.]+)）/.exec(text);
  if (!m) throw new ContentError(where, `数値が読めない: ${text}`);
  const n = Number(m[1]);
  return text.includes('%') ? n / 100 : n;
}

function lookup<T>(where: string, table: Readonly<Record<string, T>>, key: string): T {
  if (!Object.hasOwn(table, key)) throw new ContentError(where, `知らない値: ${key}（${Object.keys(table).join('・')}）`);
  return table[key]!;
}

export function convertPersonalities(book: Workbook): { content: PersonalitiesContent; summary: Record<string, number> } {
  const table = book.table(SHEET);
  const [header] = table;
  if (!header) throw new ContentError(`${book.path}#${SHEET}`, '見出しがない');
  const items = new Map(table.slice(1).map((row, i) => [row[0] ?? '', { row, line: i + 2 }]));
  const cell = (item: string, col: number): { text: string; where: string } => {
    const found = items.get(item);
    if (!found) throw new ContentError(`${book.path}#${SHEET}`, `項目「${item}」がない`);
    return { text: found.row[col] ?? '', where: `${book.path}#${SHEET}!${found.line}行` };
  };
  const personalities: PersonalityParams[] = [];
  for (let col = 1; col < header.length; col++) {
    const label = header[col]!;
    if (!label) continue;
    const id: Personality | undefined = codeOf('personality', label);
    if (!id) throw new ContentError(`${book.path}#${SHEET}!1行`, `知らない性格: ${label}`);
    const get = (item: string) => cell(item, col);
    const threshold = get('疑いを口にするしきい値（人狼度）');
    const evidence = /根拠が(\d+)つ以上/.exec(threshold.text);
    const voice = get('読み上げの声（目安）');
    const [pitchWord = '', rateWord = ''] = voice.text.split('・');
    const call = get('相手の呼び方');
    const speak = get('発言の多さ（1ラウンドの発言確率）');
    const fakeWolf = get('人狼のときに占い師を騙る割合');
    const fakeMad = get('狂人のときに騙る割合');
    const opinion = get('意見を変えやすさ');
    const color = get('チャットの色（目安）');
    personalities.push({
      id,
      label,
      description: get('一言でいうと').text,
      firstPerson: { male: get('一人称（男性）').text, female: get('一人称（女性）').text },
      callStyle: call.text.includes('呼び捨て') ? 'plain' : 'san',
      speakProbability: percent(speak.where, speak.text),
      suspicionThreshold: percent(threshold.where, threshold.text),
      minEvidence: evidence ? Number(evidence[1]) : 0,
      opinionFlexibility: lookup(opinion.where, OPINION, opinion.text),
      fakeSeerRateAsWolf: percent(fakeWolf.where, fakeWolf.text),
      fakeRateAsMadman: percent(fakeMad.where, fakeMad.text),
      voice: { pitch: lookup(voice.where, PITCH, pitchWord), rate: lookup(voice.where, RATE, rateWord) },
      color: lookup(color.where, COLOR, color.text),
    });
  }
  return {
    content: { kind: 'personalities', schemaVersion: 1, contentVersion: '1.0.0', draft: true, personalities },
    summary: { 性格: personalities.length },
  };
}

export const personalitiesConverter: Converter<'personalities'> = {
  kind: 'personalities',
  file: 'personalities.v1.json',
  build: async (root) => convertPersonalities(await readWorkbook(join(root, 'content-src/cpu-lines.v2.xlsx'))),
};
