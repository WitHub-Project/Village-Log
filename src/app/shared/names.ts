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
