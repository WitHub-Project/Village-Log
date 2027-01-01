/**
 * 文の中での呼び方（UX-16）。名前を書かなかった席は番号だけの名前なので、「3さん」ではなく「3番さん」と読めるようにする。
 * 席・一覧・ログには番号のまま出す。
 */
export const calledName = (name: string): string => (/^[0-9]+$/.test(name) ? `${name}番` : name);

/** 音声認識が別の書き方にする名前（認識したままの書き方 → 名前）。「ヤマト」は、ほとんど「大和」になる（UX-32）。 */
const HEARD_AS: readonly (readonly [heard: string, name: string])[] = [['大和', 'ヤマト']];

/** 声から起こした文の中の名前を、その村にいる人の書き方に直す。認識したままの書き方の人がいる村では直さない。 */
export function fixHeardNames(text: string, names: readonly string[]): string {
  let out = text;
  for (const [heard, name] of HEARD_AS)
    if (names.includes(name) && !names.some((n) => n.includes(heard))) out = out.replaceAll(heard, name);
  return out;
}

/** 役職名のすぐ後の「CO」（シーオー）を、音声認識が書き間違えた形。 */
const MISHEARD_CO =
  /(占い師?|霊能者?|霊媒師?|騎士|狩人|狂人|人狼|村人|対抗)(で?)(?:(?:使用|仕様|擁|用|ceo|シーオー)を?(?=し(?:ます|ました|ません))|(?:使用|仕様|しよう|ceo|シーオー)(?=です))/gi;

/**
 * 声から起こした文の「CO」を直す（REAL-13）。音声認識は「占い師COします」を「占い師使用します」と書きやすい。
 * 役職名に続く、ほかの意味にならない形だけを直す。「占い師信用します」は本当に言うことがあるので直さない。
 */
export const fixHeardCo = (text: string): string =>
  text.replace(MISHEARD_CO, '$1$2CO').replace(/(?<![a-z])co(?![a-z])/gi, 'CO');
