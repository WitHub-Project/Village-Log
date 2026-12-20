import type * as v from 'valibot';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  CONTENT_KINDS,
  codeOf,
  jaOf,
  type AdvicesContent,
  type CharactersContent,
  type ClassifierContent,
  type CpuLinesContent,
  type DictionariesContent,
  type Manifest,
  type PersonalitiesContent,
  type RegulationsContent,
  type RulesContent,
} from '@domain/content';
import { isValidRegulation } from '@domain/rules';
import { sampleContent } from './fixtures';
import type {
  AdvicesSchema,
  CharactersSchema,
  ClassifierSchema,
  CpuLinesSchema,
  DictionariesSchema,
  PersonalitiesSchema,
  RegulationsSchema,
  RulesSchema} from './schema';
import {
  ManifestSchema,
  parseContent
} from './schema';

/** readonly を外して比べる（Valibot の出力は書き換え可能な型になるため）。 */
type DeepWritable<T> = T extends readonly (infer U)[]
  ? DeepWritable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepWritable<T[K]> }
    : T;
type Out<S extends v.GenericSchema> = DeepWritable<v.InferOutput<S>>;

describe('スキーマの出力の型が domain の型と一致する', () => {
  it('全種類', () => {
    expectTypeOf<Out<typeof AdvicesSchema>>().toEqualTypeOf<DeepWritable<AdvicesContent>>();
    expectTypeOf<Out<typeof CpuLinesSchema>>().toEqualTypeOf<DeepWritable<CpuLinesContent>>();
    expectTypeOf<Out<typeof PersonalitiesSchema>>().toEqualTypeOf<DeepWritable<PersonalitiesContent>>();
    expectTypeOf<Out<typeof CharactersSchema>>().toEqualTypeOf<DeepWritable<CharactersContent>>();
    expectTypeOf<Out<typeof RegulationsSchema>>().toEqualTypeOf<DeepWritable<RegulationsContent>>();
    expectTypeOf<Out<typeof RulesSchema>>().toEqualTypeOf<DeepWritable<RulesContent>>();
    expectTypeOf<Out<typeof DictionariesSchema>>().toEqualTypeOf<DeepWritable<DictionariesContent>>();
    expectTypeOf<Out<typeof ClassifierSchema>>().toEqualTypeOf<DeepWritable<ClassifierContent>>();
    expectTypeOf<Out<typeof ManifestSchema>>().toEqualTypeOf<DeepWritable<Manifest>>();
  });
});

describe('正しい例は通る', () => {
  const samples = sampleContent();
  it.each(CONTENT_KINDS)('%s', (kind) => {
    const r = parseContent(kind, samples[kind]);
    expect(r.ok ? [] : r.issues).toEqual([]);
  });
  it('サンプルのレギュレーションは RULE-01 の検証も通る', () => {
    for (const p of samples.regulations.presets) expect(isValidRegulation(p)).toBe(true);
  });
});

describe('誤った例は、どこが違うかを返す', () => {
  const s = sampleContent();
  const bad = <T>(base: T, patch: (x: T) => unknown) => patch(structuredClone(base));
  const cases: [string, (typeof CONTENT_KINDS)[number], unknown, string][] = [
    ['kind が違う', 'advices', { ...s.advices, kind: 'cpuLines' }, 'kind'],
    ['schemaVersion が違う', 'advices', { ...s.advices, schemaVersion: 2 }, 'schemaVersion'],
    ['contentVersion の形', 'advices', { ...s.advices, contentVersion: 'v1' }, 'contentVersion'],
    ['draft がない', 'rules', (({ draft: _d, ...rest }) => rest)(s.rules), 'draft'],
    ['知らない項目', 'dictionaries', { ...s.dictionaries, extra: 1 }, 'extra'],
    ['アドバイスの型が日本語のまま', 'advices', bad(s.advices, (x) => ({ ...x, advices: [{ ...x.advices[0], type: '整理' }] })), 'advices.0.type'],
    ['状況 ID が situations にない', 'advices', bad(s.advices, (x) => ({ ...x, advices: [{ ...x.advices[0], situationId: 'Z99' }] })), '(root)'],
    ['文 ID の重複', 'advices', bad(s.advices, (x) => ({ ...x, advices: [x.advices[0], x.advices[0]] })), '(root)'],
    ['条件の役職が違う', 'advices', bad(s.advices, (x) => ({ ...x, advices: [{ ...x.advices[0], conditions: { requireSelfRole: 'fox' } }] })), 'advices.0.conditions.requireSelfRole'],
    ['セリフの差し込み欄が違う', 'cpuLines', bad(s.cpuLines, (x) => { (x.sets[0]!.lines[0] as { slots: unknown }).slots = ['対象']; return x; }), 'sets.0.lines.0.slots.0'],
    ['セットにセリフがない', 'cpuLines', bad(s.cpuLines, (x) => ({ ...x, sets: [{ ...x.sets[0], lines: [] }] })), 'sets.0.lines'],
    ['確率が1を超える', 'personalities', bad(s.personalities, (x) => { (x.personalities[0] as { speakProbability: number }).speakProbability = 1.5; return x; }), 'personalities.0.speakProbability'],
    ['性格が欠けている', 'personalities', bad(s.personalities, (x) => ({ ...x, personalities: x.personalities.slice(1) })), '(root)'],
    ['色の形', 'characters', bad(s.characters, (x) => { (x.characters[0] as { color: string }).color = 'orange'; return x; }), 'characters.0.color'],
    ['初期値のプリセットがない', 'regulations', { ...s.regulations, defaultId: 'twelve' }, '(root)'],
    ['役職の人数が欠けている', 'regulations', bad(s.regulations, (x) => { delete (x.presets[0]!.roles as Partial<Record<string, number>>).madman; return x; }), 'presets.0.roles.madman'],
    ['矛盾ルールが欠けている', 'rules', bad(s.rules, (x) => { delete (x.contradictions as Partial<Record<string, unknown>>)['C-10']; return x; }), 'contradictions.C-10'],
    ['倍率が範囲外', 'rules', bad(s.rules, (x) => { (x.features.quiet as { multiplier: number }).multiplier = 0; return x; }), 'features.quiet.multiplier'],
    ['言い換え元が空', 'dictionaries', { ...s.dictionaries, entries: [{ kind: 'role', from: [], to: '占い師' }] }, 'entries.0.from'],
    ['重みの数が合わない', 'classifier', { ...s.classifier, weights: [1, 0, 0] }, '(root)'],
    ['分類名が違う', 'classifier', { ...s.classifier, labels: ['co', 'unknown'] }, 'labels.1'],
  ];
  it.each(cases)('%s', (_name, kind, data, path) => {
    const r = parseContent(kind, data);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.map((i) => i.path)).toContain(path);
  });
});

describe('manifest', () => {
  const file = { kind: 'advices', contentVersion: '1.0.0', path: 'advices.v1.json', sha256: 'a'.repeat(64), bytes: 10, draft: true };
  it('正しい例と誤った例', async () => {
    const v = await import('valibot');
    expect(v.safeParse(ManifestSchema, { schemaVersion: 1, files: [file] }).success).toBe(true);
    expect(v.safeParse(ManifestSchema, { schemaVersion: 1, files: [{ ...file, sha256: 'xyz' }] }).success).toBe(false);
    expect(v.safeParse(ManifestSchema, { schemaVersion: 1, files: [{ ...file, path: '../secret.json' }] }).success).toBe(false);
    expect(v.safeParse(ManifestSchema, { schemaVersion: 1, files: [{ ...file, kind: 'models' }] }).success).toBe(false);
  });
});

describe('日本語とコードの対応（付録A）', () => {
  it('変換と逆変換', () => {
    expect(codeOf('role', '占い師')).toBe('seer');
    expect(codeOf('adviceStage', '決選投票前')).toBe('beforeRunoff');
    expect(codeOf('cpuLineCategory', '雑談・反応')).toBe('chat');
    expect(codeOf('lineGender', '兼用')).toBe('any');
    expect(codeOf('role', '妖狐')).toBeUndefined();
    expect(codeOf('role', 'toString')).toBeUndefined();
    expect(jaOf('personality', 'chatty')).toBe('おしゃべり');
    expect(() => jaOf('personality', 'shy')).toThrow();
  });
});
