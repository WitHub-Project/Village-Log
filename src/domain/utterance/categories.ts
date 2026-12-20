import type { CpuLineCategory, UtteranceCategory } from '../content';

/**
 * 発言の分類（仕様 5.2 の22種）と、CPU セリフの24カテゴリからの対応（NLU-03。GAP-08）。
 * セリフも盤面メモに記録するので（仕様 6.5）、セリフを言ったときにどの分類の発言として扱うかを決める。
 */
export const UTTERANCE_GROUPS = {
  declaration: ['co', 'coWithdraw', 'divineReport', 'mediumReport', 'guardReport', 'voteDeclare', 'nonCo'],
  interpersonal: ['suspect', 'defend', 'agree', 'object', 'question', 'answer'],
  progress: ['proposeProgress', 'summarize', 'requestTarget'],
  analysis: ['truthAnalysis', 'lineAnalysis', 'breakdownAnalysis'],
  other: ['changeOpinion', 'hold', 'chat'],
} as const satisfies Record<string, readonly UtteranceCategory[]>;

export type UtteranceGroup = keyof typeof UTTERANCE_GROUPS;

export function groupOf(category: UtteranceCategory): UtteranceGroup {
  for (const [g, list] of Object.entries(UTTERANCE_GROUPS) as [
    UtteranceGroup,
    readonly UtteranceCategory[],
  ][])
    if (list.includes(category)) return g;
  /* c8 ignore next */
  throw new Error(`群のない分類: ${category}`);
}

/** 対象（人）を取る分類。 */
export const TARGETED: ReadonlySet<UtteranceCategory> = new Set<UtteranceCategory>([
  'divineReport',
  'mediumReport',
  'guardReport',
  'voteDeclare',
  'suspect',
  'defend',
  'agree',
  'object',
  'question',
  'answer',
  'requestTarget',
]);

/** カテゴリの既定の対応。 */
export const CATEGORY_DEFAULTS: Readonly<Record<CpuLineCategory, UtteranceCategory>> = {
  morningReaction: 'chat',
  executionReaction: 'chat',
  gameEnd: 'chat',
  lastWords: 'chat',
  roleCo: 'co',
  resultReport: 'divineReport',
  voteDeclare: 'voteDeclare',
  proposeProgress: 'proposeProgress',
  requestTarget: 'requestTarget',
  suspect: 'suspect',
  defend: 'defend',
  agree: 'agree',
  question: 'question',
  answer: 'answer',
  object: 'object',
  truthAnalysis: 'truthAnalysis',
  lineAnalysis: 'lineAnalysis',
  breakdownAnalysis: 'breakdownAnalysis',
  summarize: 'summarize',
  changeOpinion: 'changeOpinion',
  hold: 'hold',
  userReaction: 'chat',
  chat: 'chat',
  powerPlay: 'proposeProgress',
};

/** 状況タグ単位の上書き（カテゴリの既定と違うもの）。 */
export const TAG_OVERRIDES: Readonly<Record<string, UtteranceCategory>> = {
  // 役職CO
  CO撤回: 'coWithdraw',
  非CO宣言: 'nonCo',
  非COを渋る: 'nonCo',
  COを求める: 'question',
  霊能者のCOを求める: 'question',
  騎士は出ないで: 'proposeProgress',
  騎士の護衛履歴: 'guardReport',
  // 結果報告
  霊能白: 'mediumReport',
  霊能黒: 'mediumReport',
  '霊能白（黒を出した占い師がいる）': 'mediumReport',
  '霊能黒（黒を出した占い師がいる）': 'mediumReport',
  騎士の護衛成功報告: 'guardReport',
  騎士の護衛先を伏せる: 'hold',
  // あなたへの反応
  ユーザーに同意: 'agree',
  ユーザーに反対: 'object',
  ユーザーの矛盾を指摘: 'suspect',
  ユーザーが質問に答えない: 'question',
  ユーザーに疑われた: 'answer',
  ユーザーに庇われた: 'agree',
  // 回答
  'COの有無を答える（非CO）': 'nonCo',
};

/** セットの分類（状況タグの上書きがあればそれ、なければカテゴリの既定）。 */
export function utteranceCategoryOf(category: CpuLineCategory, situationTag: string): UtteranceCategory {
  return Object.hasOwn(TAG_OVERRIDES, situationTag)
    ? TAG_OVERRIDES[situationTag]!
    : CATEGORY_DEFAULTS[category];
}
