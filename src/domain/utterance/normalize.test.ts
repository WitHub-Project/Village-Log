import { describe, expect, it } from 'vitest';
import type { DictionaryEntry } from '../content';
import { P } from '../test-support/builders';
import {
  applyDictionary,
  canonical,
  compileDictionary,
  editDistance,
  findNames,
  foldKana,
  normalize,
  type NameEntry,
} from './normalize';

const DICT: DictionaryEntry[] = [
  { kind: 'role', from: ['占い', 'うらない', '占'], to: '占い師' },
  { kind: 'role', from: ['霊能', '霊媒師', 'れいのう'], to: '霊能者' },
  { kind: 'role', from: ['狩人', 'かりうど', 'ナイト'], to: '騎士' },
  { kind: 'role', from: ['狼', 'おおかみ', 'じんろう'], to: '人狼' },
  { kind: 'synonym', from: ['人外'], to: '人狼陣営' },
  { kind: 'color', from: ['黒出し', 'くろだし'], to: '黒判定' },
  { kind: 'color', from: ['白出し', 'しろだし'], to: '白判定' },
  { kind: 'co', from: ['カミングアウト'], to: 'co' },
  { kind: 'vote', from: ['吊りたい', '吊る'], to: '処刑' },
];
const dict = compileDictionary(DICT);

describe('正規化（NFKC・かな・長音・空白・小文字）', () => {
  it.each([
    ['ＡＢＣ', 'abc'],
    ['ｱﾘｽ', 'ありす'],
    ['アリス', 'ありす'],
    ['ありす', 'ありす'],
    ['ユーマ', 'ゆーま'],
    ['ユ〜マ', 'ゆーま'],
    ['ユ～マ', 'ゆーま'],
    ['ユ－マ', 'ゆーま'],
    ['ユーーマ', 'ゆーま'],
    ['ｶｲﾄ', 'かいと'],
    ['ヴィオラ', 'ゔぃおら'],
    ['占い師 CO します', '占い師coします'],
    ['占い師　ＣＯ', '占い師co'],
    ['Ｃさん、白！', 'cさん、白!'],
    ['１２３', '123'],
    ['ケイ', 'けい'],
    ['ヶ月', 'ゖ月'],
    ['  前後の空白  ', '前後の空白'],
    ['改行\nも', '改行も'],
    ['㈱', '(株)'],
    ['1-3', '1-3'],
    ['1〜3人', '1〜3人'],
  ])('%s → %s', (input, expected) => {
    expect(normalize(input)).toBe(expected);
  });
  it('foldKana はひらがな・漢字をそのまま', () => {
    expect(foldKana('人狼ゲーム')).toBe('人狼げーむ');
  });
});

describe('言い換え辞書', () => {
  it.each([
    ['占いです', '占い師です'],
    ['占い師です', '占い師です'],
    ['うらないco', '占い師co'],
    ['霊能です', '霊能者です'],
    ['霊媒師です', '霊能者です'],
    ['狩人です', '騎士です'],
    ['ナイトです', '騎士です'],
    ['あいつは狼', 'あいつは人狼'],
    ['人外が3人', '人狼陣営が3人'],
    ['黒出しされた', '黒判定された'],
    ['白出しです', '白判定です'],
    ['カミングアウトします', 'coします'],
    ['Aを吊りたい', 'aを処刑'],
    ['今日は吊る', '今日は処刑'],
    ['人狼です', '人狼です'],
    ['じんろうです', '人狼です'],
  ])('%s → %s', (input, expected) => {
    expect(canonical(input, dict)).toBe(expected);
  });
  it('長い表記を先に当て、置き換えた部分は二度置き換えない', () => {
    expect(applyDictionary('占い師占い', dict)).toBe('占い師占い師');
    expect(
      compileDictionary([{ kind: 'synonym', from: ['a', 'ab'], to: 'x' }]).pairs.map((p) => p[0]),
    ).toEqual(['ab', 'a', 'x']);
  });
  it('辞書なしなら正規化だけ', () => {
    expect(canonical('占いです')).toBe('占いです');
  });
});

describe('編集距離', () => {
  it.each([
    ['ありす', 'ありす', 0],
    ['ありす', 'ありさ', 1],
    ['ありす', 'ありすう', 1],
    ['ありす', 'りす', 1],
    ['ありす', 'まりも', 2],
    ['', 'abc', 3],
  ])('%s / %s = %i', (a, b, d) => {
    expect(editDistance(a, b)).toBe(d);
  });
  it('上限を超えたら打ち切る', () => {
    expect(editDistance('abcdef', 'uvwxyz', 1)).toBe(2);
    expect(editDistance('a', 'abcd', 1)).toBe(2);
  });
});

describe('番号だけの名前の照合（名前を書かなかった席。UX-16）', () => {
  const names: NameEntry[] = [
    { id: P.A, name: '1' },
    { id: P.B, name: '3' },
    { id: P.C, name: '12' },
    { id: P.D, name: '10' },
    { id: P.E, name: '100' },
  ];
  const ids = (text: string) => findNames(canonical(text, dict), names).map((m) => m.id);
  it.each([
    ['3番さんが怪しい', [P.B]],
    ['３番は白でした', [P.B]],
    ['3番人狼です', [P.B]],
    ['三番に投票します', [P.B]],
    ['3さんに投票', [P.B]],
    ['12番と3番', [P.C, P.B]],
    ['十二番さん', [P.C]],
    ['十番さん', [P.D]],
    ['100番さん', [P.E]],
    ['1番に投票', [P.A]],
    ['一番さんは白', [P.A]],
    ['13番さん', []],
    ['十三番さん', []],
    ['3人います', []],
    ['3日目です', []],
    ['3番目に話した人', []],
    ['一番怪しい', []],
    ['1番怪しい', []],
    ['一番に話したい', []],
    ['1票入れます', []],
  ])('%s', (text, expected) => {
    expect(ids(text)).toEqual(expected);
  });
  it('「番」までを名前として取る', () => {
    expect(findNames('3番さんは白', names)).toEqual([{ id: P.B, start: 0, end: 2, distance: 0 }]);
  });
});

describe('名前の照合（名前と読み、編集距離1まで）', () => {
  const names: NameEntry[] = [
    { id: P.A, name: 'アリス', reading: 'ありす' },
    { id: P.B, name: 'ユウマ', reading: 'ゆうま' },
    { id: P.C, name: '健太', reading: 'けんた' },
    { id: P.D, name: 'リン', reading: 'りん' },
    { id: P.E, name: 'Kei', reading: 'けい' },
  ];
  const ids = (text: string) => findNames(canonical(text, dict), names).map((m) => m.id);
  it.each([
    ['アリスさんが怪しい', [P.A]],
    ['ありすさんが怪しい', [P.A]],
    ['アリサさんが怪しい', [P.A]],
    ['ゆうまに投票', [P.B]],
    ['ユーマに投票', [P.B]],
    ['健太さん白', [P.C]],
    ['けんたさん白', [P.C]],
    ['けんださん白', [P.C]],
    ['リンさん', [P.D]],
    ['りんさん', [P.D]],
    ['KEIさん', [P.E]],
    ['けいさん', [P.E]],
    ['アリスとユウマ', [P.A, P.B]],
    ['誰も名指ししない', []],
    ['りさん', []],
    ['役職はありません', []],
    ['ありがとうございます', []],
    ['アリサが怪しい', []],
    ['ゆーまさん', [P.B]],
    ['りんごを食べた', []],
    ['りんに投票', [P.D]],
  ])('%s', (text, expected) => {
    expect(ids(text)).toEqual(expected);
  });
  it('一致の位置と距離', () => {
    expect(findNames(normalize('アリスさん'), names)).toEqual([{ id: P.A, start: 0, end: 3, distance: 0 }]);
    expect(findNames(normalize('あリサさん'), names)[0]).toMatchObject({ id: P.A, distance: 1 });
  });
});
