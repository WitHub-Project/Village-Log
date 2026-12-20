import { append, type FactLog } from '../board/log';
import type { UtteranceCategory } from '../content';
import {
  RELATION_TYPES,
  type Fact,
  type FactEntry,
  type PlayerId,
  type RelationType,
  type Role,
} from '../types';
import { TARGETED } from './categories';
import type { Classification, Classifier } from './classify';
import { extractDeclarations, type Declaration } from './extract';
import { canonical, findNames, type Dictionary, type NameEntry } from './normalize';

/**
 * 発言の理解（設計 7.1-4、仕様 4.3・6.3。NLU-05）。宣言の抽出 → 分類 → 対象の結びつけ → 事実の候補。
 * 確信度0.9以上は自動で確定（画面は取り消しボタンを5秒出す）、それ未満は確認待ちにする。
 */

export const AUTO_CONFIRM_CONFIDENCE = 0.9;

export interface UtteranceInput {
  readonly text: string;
  readonly speaker: PlayerId;
  readonly day: number;
  readonly names: readonly NameEntry[];
  readonly dictionary?: Dictionary;
  /** 話し手がすでに名乗っている役職。 */
  readonly claimedRole?: Role;
  /** ソロでスワイプして選んだ相手。 */
  readonly swipeTarget?: PlayerId;
  /** 直前の発言者。 */
  readonly lastSpeaker?: PlayerId;
}

export interface FactCandidate {
  readonly fact: Fact;
  readonly confidence: number;
  readonly status: 'confirmed' | 'pending';
}

/** 確信度が低いときの確認（「これは〇〇さんへの疑いですか？」）。 */
export interface ConfirmPrompt {
  readonly type: RelationType;
  readonly target: PlayerId;
  /** 確認文の定型（{対象} に名前を入れる）。 */
  readonly template: string;
}

export interface Understanding {
  readonly category: UtteranceCategory;
  readonly confidence: number;
  readonly target?: PlayerId;
  /** 対象をどこから決めたか。 */
  readonly targetFrom?: 'text' | 'swipe' | 'lastSpeaker';
  readonly mentions: readonly PlayerId[];
  readonly declarations: readonly Declaration[];
  readonly facts: readonly FactCandidate[];
  readonly confirm?: ConfirmPrompt;
}

/** 確認文の定型（画面の文。生成しない）。 */
export const CONFIRM_TEMPLATES: Readonly<Record<RelationType, string>> = {
  suspect: 'これは{対象}さんへの疑いですか？',
  defend: 'これは{対象}さんを庇う発言ですか？',
  agree: 'これは{対象}さんへの同調ですか？',
  object: 'これは{対象}さんへの反論ですか？',
  question: 'これは{対象}さんへの質問ですか？',
  answer: 'これは{対象}さんへの回答ですか？',
};

const isRelation = (c: UtteranceCategory): c is RelationType =>
  (RELATION_TYPES as readonly string[]).includes(c);
const statusOf = (confidence: number): FactCandidate['status'] =>
  confidence >= AUTO_CONFIRM_CONFIDENCE ? 'confirmed' : 'pending';

/**
 * 分類の結果から理解を組み立てる。宣言が取れたときは宣言を優先する。
 * 対象は文中の名前 → スワイプの相手 → 直前の発言者の順。ただし質問は、名前もスワイプもなければ「みんなへの質問」（仕様 6.3）。
 */
export function understand(input: UtteranceInput, classification: Classification): Understanding {
  const { speaker, day } = input;
  const declarations = extractDeclarations(input.text, {
    speaker,
    day,
    names: input.names,
    ...(input.dictionary ? { dictionary: input.dictionary } : {}),
    ...(input.claimedRole ? { claimedRole: input.claimedRole } : {}),
  });
  const mentions = [
    ...new Set(findNames(canonical(input.text, input.dictionary), input.names).map((m) => m.id)),
  ].filter((p) => p !== speaker);

  const [first] = declarations;
  const category = first ? first.category : classification.category;
  const confidence = first ? first.confidence : classification.confidence;

  let target: PlayerId | undefined;
  let targetFrom: Understanding['targetFrom'];
  if (TARGETED.has(category)) {
    if (mentions[0] !== undefined) [target, targetFrom] = [mentions[0], 'text'];
    else if (input.swipeTarget !== undefined && input.swipeTarget !== speaker)
      [target, targetFrom] = [input.swipeTarget, 'swipe'];
    else if (category !== 'question' && input.lastSpeaker !== undefined && input.lastSpeaker !== speaker)
      [target, targetFrom] = [input.lastSpeaker, 'lastSpeaker'];
  }

  const facts: FactCandidate[] = [
    { fact: { kind: 'talk', day, by: speaker, mentions }, confidence: 1, status: 'confirmed' },
  ];
  for (const d of declarations)
    facts.push({ fact: d.fact, confidence: d.confidence, status: statusOf(d.confidence) });
  if (!first) {
    // 宣言の型では取れなかったが、分類で宣言とわかったもの
    const pushFact = (fact: Fact) => facts.push({ fact, confidence, status: statusOf(confidence) });
    if (category === 'nonCo') pushFact({ kind: 'nonCo', day, by: speaker });
    else if (category === 'coWithdraw') pushFact({ kind: 'coWithdraw', day, by: speaker });
    else if (category === 'voteDeclare' && target !== undefined)
      pushFact({ kind: 'voteDeclare', day, by: speaker, target });
    else if (category === 'guardReport' && target !== undefined)
      pushFact({ kind: 'guardClaim', day, by: speaker, target });
  }

  let confirm: ConfirmPrompt | undefined;
  if (isRelation(category) && target !== undefined) {
    const status = statusOf(confidence);
    facts.push({
      fact: { kind: 'relation', day, from: speaker, to: target, type: category },
      confidence,
      status,
    });
    if (status === 'pending') confirm = { type: category, target, template: CONFIRM_TEMPLATES[category] };
  }

  return {
    category,
    confidence,
    ...(target !== undefined && targetFrom ? { target, targetFrom } : {}),
    mentions,
    declarations,
    facts,
    ...(confirm ? { confirm } : {}),
  };
}

/** 分類器を通して理解する。宣言が取れた発言は分類器に回さない。 */
export async function understandUtterance(
  input: UtteranceInput,
  classifier: Classifier,
): Promise<Understanding> {
  const quick = understand(input, { category: 'chat', confidence: 0, fallback: true, best: 'chat' });
  if (quick.declarations.length > 0) return quick;
  const [classification] = await classifier.classify([input.text]);
  return understand(input, classification!);
}

/** 確認文に名前を入れる。 */
export function confirmText(prompt: ConfirmPrompt, nameOf: (p: PlayerId) => string): string {
  return prompt.template.replace('{対象}', nameOf(prompt.target));
}

/** 理解した事実をログに足す（確信度と元の発言を付ける）。 */
export function recordUnderstanding(
  log: FactLog,
  u: Understanding,
  opts: { readonly at: number; readonly sourceUtteranceId?: string },
): { log: FactLog; entries: FactEntry[] } {
  const entries: FactEntry[] = [];
  let current = log;
  for (const c of u.facts) {
    const r = append(current, c.fact, {
      at: opts.at,
      status: c.status,
      confidence: c.confidence,
      ...(opts.sourceUtteranceId !== undefined ? { sourceUtteranceId: opts.sourceUtteranceId } : {}),
    });
    current = r.log;
    entries.push(r.entry);
  }
  return { log: current, entries };
}
