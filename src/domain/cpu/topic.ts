import type { QuestionTopic } from './intent';

/**
 * あなたが書いた質問の文から、質問の話題を決める（UX-08）。名指しされた CPU は、この話題に合うセリフで答える。
 * 決まった語を探すだけ（文は作らない）。どれにも当たらなければ undefined（CPU は話題を問わない答えを選ぶ）。
 * 細かい話題から順に見る（「占った理由」は理由より占いの理由、「投票先を変えた」は投票より変更）。
 */
const RULES: readonly (readonly [QuestionTopic, readonly string[]])[] = [
  ['voteChange', ['投票先を変', '票を変', '投票を変']],
  ['divineReason', ['占った理由', 'なぜ占', 'なんで占', 'どうして占', '占い先']],
  ['lateCo', ['遅', '今さら', 'いまさら', '今になって']],
  ['defendReason', ['庇', 'かば']],
  ['opinionChange', ['意見を変', '意見が変', '考えを変', '考えが変']],
  ['truth', ['本物', '偽物', '真占', '真贋', 'どっちが本']],
  ['line', ['ライン', '繋が', 'つなが']],
  ['result', ['結果']],
  ['role', ['役職', 'CO', '正体', '何者']],
  ['vote', ['投票', '票', '吊']],
  ['suspect', ['怪し', 'あやし', '疑', '人狼', '狼', '黒']],
  ['reason', ['理由', 'なぜ', 'なんで', 'どうして']],
];

export function questionTopicOf(text: string): QuestionTopic | undefined {
  const t = text.normalize('NFKC').toUpperCase();
  for (const [topic, words] of RULES) if (words.some((w) => t.includes(w))) return topic;
  return undefined;
}
