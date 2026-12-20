import { join } from 'node:path';
import {
  CONTRADICTION_IDS,
  FEATURE_IDS,
  codeOf,
  type ContradictionId,
  type ContradictionRule,
  type FeatureId,
  type FeatureRule,
  type RulesContent,
} from '../../src/domain/content';
import type { Converter } from './pipeline';
import { RULES_SHEETS } from './seed/rules';
import { ContentError, readWorkbook, type Workbook } from './xlsx';

/** 推理とアドバイスの設定値（CNT-08。仕様 5.3・5.4・5.5、設計 7.2）。content-src/rules.xlsx から作る。すべて仮の値（draft）。 */

const YES_NO: Readonly<Record<string, boolean>> = { はい: true, いいえ: false };

function num(where: string, text: string): number {
  const n = Number(text);
  if (text === '' || !Number.isFinite(n)) throw new ContentError(where, `数が読めない: 「${text}」`);
  return n;
}

export function convertRules(book: Workbook): { content: RulesContent; summary: Record<string, number> } {
  const contradictions: Partial<Record<ContradictionId, ContradictionRule>> = {};
  for (const { row, cells } of book.rows(RULES_SHEETS.contradictions)) {
    const where = `${book.path}#${RULES_SHEETS.contradictions}!${row}行`;
    const id = cells.id as ContradictionId;
    if (!CONTRADICTION_IDS.includes(id)) throw new ContentError(where, `知らないルール: ${cells.id}`);
    const severity = codeOf('severity', cells['種別'] ?? '');
    if (!severity) throw new ContentError(where, `知らない種別: 「${cells['種別']}」`);
    const enabled = YES_NO[cells['有効'] ?? ''];
    if (enabled === undefined) throw new ContentError(where, `有効は はい・いいえ（「${cells['有効']}」）`);
    const disabled = (cells['無効にするレギュレーション'] ?? '').split('・').map((s) => s.trim()).filter(Boolean);
    if (!cells['表示文']) throw new ContentError(where, '表示文が空');
    contradictions[id] = { severity, enabled, disabledFor: disabled, message: cells['表示文'] };
  }
  const missingC = CONTRADICTION_IDS.filter((id) => !contradictions[id]);
  if (missingC.length) throw new ContentError(`${book.path}#${RULES_SHEETS.contradictions}`, `ルールが足りない: ${missingC.join('・')}`);

  const features: Partial<Record<FeatureId, FeatureRule>> = {};
  for (const { row, cells } of book.rows(RULES_SHEETS.features)) {
    const where = `${book.path}#${RULES_SHEETS.features}!${row}行`;
    const id = cells.id as FeatureId;
    if (!FEATURE_IDS.includes(id)) throw new ContentError(where, `知らない特徴: ${cells.id}`);
    const multiplier = num(where, cells['倍率'] ?? '');
    if (multiplier <= 0) throw new ContentError(where, `倍率は正の数（${multiplier}）`);
    features[id] = { multiplier, reason: cells['根拠の表示文'] ?? '' };
  }
  const missingF = FEATURE_IDS.filter((id) => !features[id]);
  if (missingF.length) throw new ContentError(`${book.path}#${RULES_SHEETS.features}`, `特徴が足りない: ${missingF.join('・')}`);

  const values = new Map<string, number>();
  for (const { row, cells } of book.rows(RULES_SHEETS.values))
    values.set(cells['項目'] ?? '', num(`${book.path}#${RULES_SHEETS.values}!${row}行`, cells['値'] ?? ''));
  const value = (key: string, range: readonly [number, number]) => {
    const where = `${book.path}#${RULES_SHEETS.values}「${key}」`;
    const v = values.get(key);
    if (v === undefined) throw new ContentError(where, '項目がない');
    if (v < range[0] || v > range[1]) throw new ContentError(where, `${range[0]}〜${range[1]}の範囲外（${v}）`);
    return v;
  };
  const content: RulesContent = {
    kind: 'rules',
    schemaVersion: 1,
    contentVersion: '1.0.0',
    draft: true,
    contradictions: contradictions as Record<ContradictionId, ContradictionRule>,
    features: features as Record<FeatureId, FeatureRule>,
    lineWeights: {
      defend: value('ライン・庇い', [-5, 5]),
      agree: value('ライン・同調', [-5, 5]),
      sameVote: value('ライン・同じ投票先', [-5, 5]),
      suspect: value('ライン・疑い', [-5, 5]),
    },
    thresholds: { autoConfirm: value('自動確定のしきい値', [0, 1]), classify: value('分類のしきい値', [0, 1]) },
    displayStep: value('表示の刻み', [0.01, 0.25]),
    hiddenRoleWeights: {
      seer: value('潜伏の重み・占い師', [Number.MIN_VALUE, 1]),
      medium: value('潜伏の重み・霊能者', [Number.MIN_VALUE, 1]),
      knight: value('潜伏の重み・騎士', [Number.MIN_VALUE, 1]),
    },
    adviceWeights: {
      situation: value('アドバイス・状況タグ', [-1, 1]),
      similarity: value('アドバイス・意味の近さ', [-1, 1]),
      pendingAction: value('アドバイス・まだしていない行動', [-1, 1]),
      contradiction: value('アドバイス・矛盾', [-1, 1]),
      recentlyShown: value('アドバイス・直前に出した文', [-1, 1]),
    },
    recentWindowMs: value('同じ文を減点する時間（分）', [0, 60]) * 60_000,
  };
  return { content, summary: { 矛盾ルール: CONTRADICTION_IDS.length, 特徴: FEATURE_IDS.length } };
}

export const rulesConverter: Converter<'rules'> = {
  kind: 'rules',
  file: 'rules.v1.json',
  build: async (root) => convertRules(await readWorkbook(join(root, 'content-src/rules.xlsx'))),
};
