import { join } from 'node:path';
import {
  codeOf,
  type Advice,
  type AdviceConditions,
  type AdvicesContent,
  type Situation,
} from '../../src/domain/content';
import type { Role } from '../../src/domain/types';
import type { Converter } from './pipeline';
import { ContentError, readWorkbook, type Workbook } from './xlsx';

/** 発言アドバイス（CNT-03。設計 7.2、仕様 5.6・9、PLAN 付録B.1）。content-src/advices.v1.xlsx のシート「定型文」から作る。 */
export const SHEET = '定型文';

const SITUATION_ID = /^[CVFMKWX]\d{2}$/;
const SLOT = /\{([^}]+)\}/g;

/** 使わない条件（付録B.1）。「／」で区切った組み合わせはそれぞれの和。 */
const CONDITIONS: Readonly<Record<string, AdviceConditions>> = {
  自分が人狼でないときは使わない: { requireSelfRole: 'werewolf' },
  自分が占い師でないときは使わない: { requireSelfRole: 'seer' },
  自分が霊能者でないときは使わない: { requireSelfRole: 'medium' },
  自分が騎士でないときは使わない: { requireSelfRole: 'knight' },
  自分が狂人でないときは使わない: { requireSelfRole: 'madman' },
  差し込み欄が埋まらないときは表示しない: { hideIfUnfilled: true },
  自分が騎士のときはK系を使う: { excludeSelfRoles: ['knight'] },
  '人狼・狂人の役職では使わない（W系を使う）': { excludeSelfRoles: ['werewolf', 'madman'] },
};

export function parseConditions(where: string, text: string): AdviceConditions {
  let out: { requireSelfRole?: Role; excludeSelfRoles?: Role[]; hideIfUnfilled?: boolean } = {};
  for (const part of text.split('／').map((s) => s.trim()).filter(Boolean)) {
    if (!Object.hasOwn(CONDITIONS, part)) throw new ContentError(where, `知らない使わない条件: 「${part}」`);
    const c = CONDITIONS[part]!;
    if (c.requireSelfRole && out.requireSelfRole && out.requireSelfRole !== c.requireSelfRole)
      throw new ContentError(where, `役職の条件が2つある: ${text}`);
    out = {
      ...out,
      ...(c.requireSelfRole ? { requireSelfRole: c.requireSelfRole } : {}),
      ...(c.excludeSelfRoles ? { excludeSelfRoles: [...(out.excludeSelfRoles ?? []), ...c.excludeSelfRoles] } : {}),
      ...(c.hideIfUnfilled ? { hideIfUnfilled: true } : {}),
    };
  }
  return out;
}

const slotsIn = (text: string) => [...new Set([...text.matchAll(SLOT)].map((m) => m[1]!))];

export function convertAdvices(book: Workbook): {
  content: AdvicesContent;
  review: { total: number; unreviewed: number };
  summary: Record<string, number>;
} {
  const advices: Advice[] = [];
  const situations = new Map<string, Situation & { row: number; sceneText: string }>();
  const tagToId = new Map<string, string>();
  const combos = new Map<string, number>();
  const ids = new Set<string>();
  let unreviewed = 0;
  for (const { row, cells } of book.rows(SHEET)) {
    const where = `${book.path}#${SHEET}!${row}行`;
    const c = (k: string) => cells[k] ?? '';
    const pick = <T extends Parameters<typeof codeOf>[0]>(table: T, key: string) => {
      const code = codeOf(table, c(key));
      if (code === undefined) throw new ContentError(where, `知らない${key}: 「${c(key)}」`);
      return code;
    };
    const id = c('文ID');
    if (!/^A-\d{4}$/.test(id)) throw new ContentError(where, `文ID の形が違う: 「${id}」`);
    if (ids.has(id)) throw new ContentError(where, `文ID が重なっている: ${id}`);
    ids.add(id);
    const situationId = c('状況ID');
    const tag = c('状況タグ');
    if (!SITUATION_ID.test(situationId)) throw new ContentError(where, `状況ID の形が違う: 「${situationId}」`);
    if (!tag) throw new ContentError(where, '状況タグが空');
    const knownTag = tagToId.get(tag);
    if (knownTag !== undefined && knownTag !== situationId)
      throw new ContentError(where, `状況タグ「${tag}」が ${knownTag} と ${situationId} の両方にある`);
    tagToId.set(tag, situationId);
    const sceneText = c('想定場面');
    const known = situations.get(situationId);
    if (known) {
      if (known.tag !== tag) throw new ContentError(where, `状況 ${situationId} のタグが ${known.row}行目と違う`);
      if (known.sceneText !== sceneText) throw new ContentError(where, `状況 ${situationId} の想定場面が ${known.row}行目と違う`);
    } else {
      const scenes = sceneText.split('／').map((s) => s.trim()).filter(Boolean);
      if (scenes.length === 0) throw new ContentError(where, '想定場面が空');
      situations.set(situationId, { id: situationId, tag, scenes, row, sceneText });
    }
    const text = c('本文');
    if (!text) throw new ContentError(where, '本文が空');
    const slots = c('差し込み欄').split('、').map((s) => s.trim()).filter(Boolean);
    const used = slotsIn(text);
    if ([...used].sort().join('、') !== [...slots].sort().join('、'))
      throw new ContentError(where, `差し込み欄（${slots.join('、') || 'なし'}）が本文（${used.join('、') || 'なし'}）と合わない`);
    const plainText = c('差し込みなしの文');
    if (plainText && slotsIn(plainText).length) throw new ContentError(where, '差し込みなしの文に差し込み欄がある');
    const conditions = parseConditions(where, c('使わない条件'));
    if (slots.length && !plainText && !conditions.hideIfUnfilled)
      throw new ContentError(where, '差し込みなしの文がないのに「差し込み欄が埋まらないときは表示しない」がない');
    const type = pick('adviceType', '型');
    const level = pick('adviceLevel', '対象レベル');
    const combo = `${situationId}・${type}・${level}`;
    if (combos.has(combo)) throw new ContentError(where, `（状況×型×レベル）${combo} が ${combos.get(combo)}行目にもある`);
    combos.set(combo, row);
    const reviewer = c('監修者');
    const approvedAt = c('承認日');
    if (!reviewer || !approvedAt) unreviewed++;
    advices.push({
      id,
      role: pick('adviceRole', '対象役職'),
      type,
      stage: pick('adviceStage', 'フェーズ'),
      level,
      situationId,
      text,
      ...(plainText ? { plainText } : {}),
      slots,
      conditions,
      version: c('版') || 'v1',
      ...(reviewer ? { reviewer } : {}),
      ...(approvedAt ? { approvedAt } : {}),
    });
  }
  // （状況×型×レベル）がちょうど1文（各状況で 3×3 がそろう）
  for (const s of situations.values()) {
    const n = [...combos.keys()].filter((k) => k.startsWith(`${s.id}・`)).length;
    if (n !== 9) throw new ContentError(`${book.path}#${SHEET}`, `状況 ${s.id} の（型×レベル）が ${n} 通り（9 通りのはず）`);
  }
  const list: Situation[] = [...situations.values()]
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map(({ id, tag, scenes }) => ({ id, tag, scenes }));
  return {
    content: { kind: 'advices', schemaVersion: 1, contentVersion: '1.0.0', draft: true, situations: list, advices },
    review: { total: advices.length, unreviewed },
    summary: {
      文: advices.length,
      状況: list.length,
      場面文: list.reduce((n, s) => n + s.scenes.length, 0),
    },
  };
}

export const advicesConverter: Converter<'advices'> = {
  kind: 'advices',
  file: 'advices.v1.json',
  build: async (root) => convertAdvices(await readWorkbook(join(root, 'content-src/advices.v1.xlsx'))),
};
