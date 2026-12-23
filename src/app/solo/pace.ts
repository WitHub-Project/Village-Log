/**
 * ソロの議論の間（ADR 0029・0035）。CPU の発言は、読み終えてから次が出るようにする。
 * 字幕の目安の1秒に4文字で読めるように決めた（18文字のあとは約4.5秒）。
 */

/** 間の基準（ミリ秒）。画面テストでは縮める。 */
export const LINE_INTERVAL_MS = 3200;

/** 次の人が話し始めるまでの間。長い発言は読む時間を取り、あなたへの問いかけには答える時間を取る。 */
export function pauseAfter(line: { readonly text: string; readonly toYou: boolean }, base: number): number {
  const read = Math.min(2.2, 0.7 + [...line.text].length / 25);
  return base * read * (line.toYou ? 2 : 1);
}

/** あなたの発言のあと、返事が来るまで（訂正できるように待つ）。 */
export const afterYou = (base: number): number => base * 1.3;

/** 議論が終わってから投票に移るまで（最後に話す時間）。 */
export const beforeVote = (base: number): number => base * 2.6;
