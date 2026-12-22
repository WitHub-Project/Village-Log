import { describe, expect, it } from 'vitest';
import type { DictionaryEntry } from '../content';
import { P } from '../test-support/builders';
import type { PlayerId, Role } from '../types';
import { DECLARATION_CONFIDENCE, extractDeclarations, type Declaration } from './extract';
import { compileDictionary, type NameEntry } from './normalize';

const names: NameEntry[] = [
  { id: P.A, name: 'アリス', reading: 'ありす' },
  { id: P.B, name: 'ボブ', reading: 'ぼぶ' },
  { id: P.C, name: '健太', reading: 'けんた' },
  { id: P.D, name: 'リン', reading: 'りん' },
  { id: P.E, name: 'ユウマ', reading: 'ゆうま' },
  { id: P.F, name: 'サクラ', reading: 'さくら' },
  { id: P.H, name: 'ハナ', reading: 'はな' },
];
const letter: Record<PlayerId, string> = Object.fromEntries(Object.entries(P).map(([k, v]) => [v, k]));
const dictionary = compileDictionary([
  { kind: 'color', from: ['黒出し', 'くろだし'], to: '黒' },
  { kind: 'color', from: ['白出し', 'しろだし'], to: '白' },
  { kind: 'co', from: ['カミングアウト'], to: 'co' },
] satisfies DictionaryEntry[]);

/** 宣言を短い文字列にする（例: co:seer・divine:A:white・vote:B）。 */
function brief(d: Declaration): string {
  const f = d.fact;
  switch (f.kind) {
    case 'co':
      return `co:${f.role}`;
    case 'coWithdraw':
      return 'withdraw';
    case 'nonCo':
      return 'nonCo';
    case 'divine':
    case 'medium':
      return `${f.kind}:${letter[f.target]}:${f.result}`;
    case 'guardClaim':
      return `guard:${letter[f.target]}`;
    case 'voteDeclare':
      return `vote:${letter[f.target]}`;
  }
}
const run = (text: string, claimedRole?: Role) =>
  extractDeclarations(text, {
    speaker: P.H,
    day: 2,
    names,
    dictionary,
    ...(claimedRole ? { claimedRole } : {}),
  }).map(brief);

describe('役職 CO', () => {
  it.each([
    ['占い師です', ['co:seer']],
    ['占い師COします', ['co:seer']],
    ['占いCO', ['co:seer']],
    ['うらないしです', ['co:seer']],
    ['わたしが占い師です', ['co:seer']],
    ['私も占い師です', ['co:seer']],
    ['実は、占い師です', ['co:seer']],
    ['はい、占い師です。', ['co:seer']],
    ['本物の占い師です', ['co:seer']],
    ['ぼくは占い師だよ', ['co:seer']],
    ['占い師として名乗ります', ['co:seer']],
    ['霊能者です', ['co:medium']],
    ['霊能CO', ['co:medium']],
    ['霊媒師です', ['co:medium']],
    ['騎士です', ['co:knight']],
    ['狩人COします', ['co:knight']],
    ['ナイトです', ['co:knight']],
    ['人狼です', ['co:werewolf']],
    ['狂人です', ['co:madman']],
    ['では、霊能COします', ['co:medium']],
    ['占い師カミングアウトします', ['co:seer']],
    ['占い師ですか？', []],
    ['占い師なのかな', []],
    ['占い師じゃないです', []],
    ['アリスさんは占い師です', []],
    ['アリスさんは、占い師です', []],
    ['対抗の占い師COは偽物', []],
    ['ボブさんの占い師COは怪しい', []],
    ['占い師の人は出てきて', []],
    ['占い結果を待ちましょう', []],
    ['占い師だけ残しましょう', []],
    ['占い師だったアリスさんが襲われた', []],
    ['人狼だと決めつけないで', []],
    ['村人だけで話そう', []],
    ['占い師として考えると', []],
    ['騎士ですけど', []],
    ['占い師だ。アリスさん黒', ['co:seer', 'divine:A:black']],
  ])('%s', (text, expected) => {
    expect(run(text)).toEqual(expected);
  });
});

describe('CO 撤回と非 CO', () => {
  it.each([
    ['さっきのCOは撤回します', ['withdraw']],
    ['占い師COを取り下げます', ['withdraw']],
    ['COを取り消します', ['withdraw']],
    ['占い師は嘘でした', ['withdraw']],
    ['アリスさんのCO撤回は怪しい', []],
    ['非COです', ['nonCo']],
    ['役職はありません', ['nonCo']],
    ['役職なしです', ['nonCo']],
    ['COはないです', ['nonCo']],
    ['村人です', ['nonCo']],
    ['ただの村人だよ', ['nonCo']],
    ['素村です', ['nonCo']],
    ['村人CO', ['nonCo']],
    ['アリスさんは役職なしって言ってた', []],
    ['役職はない？', []],
  ])('%s', (text, expected) => {
    expect(run(text)).toEqual(expected);
  });
});

describe('占いの結果', () => {
  it.each([
    ['アリスさんは白でした', ['divine:A:white']],
    ['アリスさん白', ['divine:A:white']],
    ['アリスさん黒です', ['divine:A:black']],
    ['ボブさんを占って、黒でした', ['divine:B:black']],
    ['ボブさんを占ったら白でした', ['divine:B:white']],
    ['昨夜はリンさんを占って白', ['divine:D:white']],
    ['占い結果、健太さんは黒', ['divine:C:black']],
    ['けんたくん、しろでした', ['divine:C:white']],
    ['ユウマさんに黒出しです', ['divine:E:black']],
    ['サクラさんに白出し', ['divine:F:white']],
    ['アリスさんは人間でした', ['divine:A:white']],
    ['アリスさんは人狼でした', ['divine:A:black']],
    ['アリスさん白、ボブさん黒', ['divine:A:white', 'divine:B:black']],
    ['占い師です。アリスさんは白でした', ['co:seer', 'divine:A:white']],
    ['占い師CO、リンさん黒', ['co:seer', 'divine:D:black']],
    ['アリスさん、白い気がする', []],
    ['アリスさんは白っぽい', []],
    ['アリスさんは白だと思う', []],
    ['アリスさんは白ですか', []],
    ['アリスさんは人狼だと思う', []],
    ['アリスさんは人狼っぽい', []],
    ['アリスさん白かったよね', []],
    ['ボブさんはアリスさんに白を出した', []],
    ['もしアリスさんが黒なら吊りましょう', []],
    ['ハナは白です', []],
    ['アリスさんは黒くない', []],
  ])('%s', (text, expected) => {
    expect(run(text)).toEqual(expected);
  });
});

describe('霊能の結果', () => {
  it.each([
    ['霊能者です。昨日のアリスさんは白でした', ['co:medium', 'medium:A:white']],
    ['霊能結果、ボブさんは黒', ['medium:B:black']],
    ['処刑されたリンさんは人間でした', ['medium:D:white']],
    ['吊られた健太さんは黒', ['medium:C:black']],
    ['霊能CO。ユウマさんは人狼でした', ['co:medium', 'medium:E:black']],
  ])('%s', (text, expected) => {
    expect(run(text)).toEqual(expected);
  });
  it('手がかりがなければ名乗っている役職で決める', () => {
    expect(run('アリスさんは白でした', 'medium')).toEqual(['medium:A:white']);
    expect(run('アリスさんは白でした', 'seer')).toEqual(['divine:A:white']);
  });
  it('占いの言葉が後に出ていれば占いの結果', () => {
    expect(run('霊能の結果を待つ前に。占ったらアリスさん黒でした')).toEqual(['divine:A:black']);
  });
});

describe('護衛先', () => {
  it.each([
    ['アリスさんを守りました', ['guard:A']],
    ['昨夜はボブさんを守っていました', ['guard:B']],
    ['健太さんを護衛しました', ['guard:C']],
    ['リンさん護衛成功です', ['guard:D']],
    ['護衛先はユウマさんです', ['guard:E']],
    ['守ったのはサクラさん', ['guard:F']],
    ['騎士です。アリスさんを守ってました', ['co:knight', 'guard:A']],
    ['アリスさんを守ってください', []],
    ['アリスさんを守ります', []],
    ['誰を守った？', []],
    ['アリスさんを守ったかもしれない', []],
  ])('%s', (text, expected) => {
    expect(run(text)).toEqual(expected);
  });
});

describe('投票先の宣言', () => {
  it.each([
    ['アリスさんに投票します', ['vote:A']],
    ['アリスさんに入れます', ['vote:A']],
    ['ボブさんに一票', ['vote:B']],
    ['今日はリンさんに入れる', ['vote:D']],
    ['投票先はユウマさんです', ['vote:E']],
    ['投票先、サクラさん', ['vote:F']],
    ['健太さんへ投票します', ['vote:C']],
    ['けんたくんに入れるね', ['vote:C']],
    ['ボブさんが怪しいので、ボブさんに投票します', ['vote:B']],
    ['迷っているけど、アリスさんに入れます', ['vote:A']],
    ['アリスさんには入れません', []],
    ['アリスさんに投票しない', []],
    ['昨日はアリスさんに入れた', []],
    ['アリスさんに投票しました', []],
    ['誰に入れる？', []],
    ['アリスさんに入れますか？', []],
    ['もしボブさんが黒ならボブさんに入れます', []],
    ['ボブさんはアリスさんに投票', []],
    ['ハナに投票', []],
  ])('%s', (text, expected) => {
    expect(run(text)).toEqual(expected);
  });
});

describe('組み合わせと共通の性質', () => {
  it.each([
    ['占い師です。アリスさん白。今日はボブさんに投票します', ['co:seer', 'divine:A:white', 'vote:B']],
    ['騎士CO。護衛先はリンさん。ユウマさんに入れます', ['co:knight', 'guard:D', 'vote:E']],
    ['非COです。サクラさんに投票', ['nonCo', 'vote:F']],
    ['ＣＯします、占い師です！', ['co:seer']],
    ['アリサさんは白でした', ['divine:A:white']],
    ['ゆーまさんに入れます', ['vote:E']],
    ['よろしくお願いします', []],
    ['ありがとうございます', []],
    ['今日は誰を吊りましょうか', []],
    ['アリスさんが怪しいと思います', []],
  ])('%s', (text, expected) => {
    expect(run(text)).toEqual(expected);
  });
  it('確信度0.95・話し手と日が入り、同じ宣言は1つにまとめる', () => {
    const d = extractDeclarations('占い師です。占い師CO。アリスさん白、アリスさん白', {
      speaker: P.H,
      day: 3,
      names,
    });
    expect(d).toHaveLength(2);
    expect(d[0]).toEqual({
      category: 'co',
      fact: { kind: 'co', day: 3, by: P.H, role: 'seer' },
      confidence: DECLARATION_CONFIDENCE,
    });
    expect(d[1]!.category).toBe('divineReport');
    expect(DECLARATION_CONFIDENCE).toBe(0.95);
  });
  it('番号で呼ぶ席（名前を書かなかった席。UX-16）の宣言も取り出す', () => {
    const seats = [
      { id: P.A, name: '3' },
      { id: P.B, name: '12' },
    ];
    const facts = (text: string) =>
      extractDeclarations(text, { speaker: P.H, day: 1, names: seats }).map((d) => d.fact);
    expect(facts('占い師です。3番さんは白でした')).toContainEqual({
      kind: 'divine',
      day: 1,
      by: P.H,
      target: P.A,
      result: 'white',
    });
    expect(facts('十二番に投票します')).toEqual([{ kind: 'voteDeclare', day: 1, by: P.H, target: P.B }]);
    expect(facts('3人に投票が割れました')).toEqual([]);
  });
});
