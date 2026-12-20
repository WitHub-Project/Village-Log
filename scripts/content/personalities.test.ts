import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseContent } from '../../src/app/content/schema';
import { convertPersonalities, SHEET } from './personalities';
import { readWorkbook, type Workbook } from './xlsx';

const root = resolve(import.meta.dirname, '../..');

describe('性格の数値（付録B.3）', () => {
  it('cpu-lines.v2.xlsx の「性格の言い回し」から作る', async () => {
    const { content } = convertPersonalities(await readWorkbook(resolve(root, 'content-src/cpu-lines.v2.xlsx')));
    expect(parseContent('personalities', content).ok).toBe(true);
    const by = Object.fromEntries(content.personalities.map((p) => [p.id, p]));
    expect(content.personalities.map((p) => p.id)).toEqual(['calm', 'bold', 'careful', 'chatty']);
    expect([by.calm!.speakProbability, by.bold!.speakProbability, by.careful!.speakProbability, by.chatty!.speakProbability]).toEqual([0.5, 0.6, 0.4, 0.8]);
    expect([by.calm!.suspicionThreshold, by.bold!.suspicionThreshold, by.careful!.suspicionThreshold, by.chatty!.suspicionThreshold]).toEqual([0.4, 0.25, 0.4, 0.3]);
    expect([by.calm!.minEvidence, by.bold!.minEvidence, by.careful!.minEvidence, by.chatty!.minEvidence]).toEqual([0, 0, 2, 0]);
    expect([by.calm!.fakeSeerRateAsWolf, by.bold!.fakeSeerRateAsWolf, by.careful!.fakeSeerRateAsWolf, by.chatty!.fakeSeerRateAsWolf]).toEqual([0.2, 0.6, 0.3, 0.4]);
    expect([by.calm!.fakeRateAsMadman, by.bold!.fakeRateAsMadman, by.careful!.fakeRateAsMadman, by.chatty!.fakeRateAsMadman]).toEqual([0.5, 0.8, 0.5, 0.7]);
    expect(by.bold!.callStyle).toBe('plain');
    expect(by.calm!.callStyle).toBe('san');
    expect(by.chatty!.firstPerson).toEqual({ male: 'ぼく', female: 'あたし' });
    expect(by.bold!.opinionFlexibility).toBeLessThan(by.calm!.opinionFlexibility);
    expect(content.draft).toBe(true);
  });
  it('知らない値は、シートと行番号つきで止める', () => {
    const fake = (rows: string[][]): Workbook => ({ path: 'x.xlsx', sheetNames: () => [SHEET], table: () => rows, rows: () => [] });
    const header = ['項目', '穏やか'];
    expect(() => convertPersonalities(fake([['項目', '内気']]))).toThrow('知らない性格');
    expect(() => convertPersonalities(fake([header, ['一言でいうと', 'x']]))).toThrow('がない');
  });
});
