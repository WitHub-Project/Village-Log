/** 段階（設計 4.1・4.2）。 */
export const PHASES = [
  'setup',
  'night0',
  'morning',
  'day',
  'vote',
  'runoff',
  'execution',
  'night',
  'ended',
] as const;
export type Phase = (typeof PHASES)[number];

/** 投票の段階か（決選を含む）。 */
export function isVoting(phase: Phase): boolean {
  return phase === 'vote' || phase === 'runoff';
}

/** 夜の段階か（初日の夜を含む）。 */
export function isNight(phase: Phase): boolean {
  return phase === 'night' || phase === 'night0';
}
