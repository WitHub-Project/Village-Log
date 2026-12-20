import { describe, expect, it } from 'vitest';
import advicesJson from '../../../content/advices.v1.json';
import type { AdvicesContent } from '../content';
import { referenceRank } from '../ports/fakes';
import { adviceInput, type AdviceCase } from '../test-support/advice';
import { P } from '../test-support/builders';
import type { Fact, PlayerId } from '../types';
import { adviceCandidates, RECENT_MS, selectAdvices, type AdviceRequest, type UserLevel } from './select';

const content = advicesJson as unknown as AdvicesContent;
const { A, D, F, G, H, I } = P;
const twoSeers: Fact[] = [
  { kind: 'co', day: 1, by: A, role: 'seer' },
  { kind: 'co', day: 1, by: F, role: 'seer' },
];
const req = (
  c: AdviceCase,
  level: UserLevel = 'beginner',
  extra: Partial<AdviceRequest> = {},
): AdviceRequest => ({
  input: adviceInput(c),
  nameOf: (p) => String(p),
  level,
  now: 1_000_000,
  rank: referenceRank,
  seed: 1,
  ...extra,
});

describe('アドバイスの選択（ADV-07）', () => {
  const players: PlayerId[] = [A, P.B, P.C, D, F, G];

  it('絞り込みはおよそ20〜50文。役職・段階・レベル・使わない条件を守る', () => {
    for (const you of players)
      for (const day of [1, 2, 3])
        for (const level of ['beginner', 'intermediate'] as const) {
          const r = req({ you, day, facts: twoSeers }, level);
          const cands = adviceCandidates(content, r);
          expect(cands.length, `${you} ${day}日目 ${level}`).toBeGreaterThanOrEqual(10);
          expect(cands.length).toBeLessThanOrEqual(60);
          for (const c of cands) {
            expect(['all', r.input.role]).toContain(c.advice.role);
            expect(r.input.stages).toContain(c.advice.stage);
            expect(['common', level]).toContain(c.advice.level);
            if (c.advice.conditions.requireSelfRole)
              expect(c.advice.conditions.requireSelfRole).toBe(r.input.role);
            expect(c.text).not.toMatch(/[{}]/);
          }
        }
  });

  it('型ごとに1文（整理・質問・主張）。初心者は質問型が先頭', () => {
    const picked = selectAdvices(content, req({ you: G, facts: twoSeers }));
    expect(picked).toHaveLength(3);
    expect(new Set(picked.map((p) => p.type)).size).toBe(3);
    expect(picked[0]!.type).toBe('ask');
    expect(picked.every((p) => p.advice.level !== 'intermediate')).toBe(true);
    const mid = selectAdvices(content, req({ you: G, facts: twoSeers }, 'intermediate'));
    expect(mid.every((p) => p.advice.level !== 'beginner')).toBe(true);
    expect(mid.map((p) => p.score)).toEqual([...mid.map((p) => p.score)].sort((a, b) => b - a));
  });

  it('理由タグ: 状況タグと、効いた要素（まだしていない行動・矛盾・話の流れ）', () => {
    const vote = selectAdvices(content, req({ you: G, phase: 'vote' }));
    expect(
      vote.some((p) => p.reasons[0] === '投票先を言っていない' && p.reasons.includes('まだしていない行動')),
    ).toBe(true);
    const broken: Fact[] = [
      { kind: 'voteDeclare', day: 2, by: H, target: D },
      { kind: 'vote', day: 2, by: H, target: I, runoff: false },
    ];
    const c = adviceCandidates(content, req({ you: G, facts: broken }));
    expect(c.some((x) => x.advice.situationId === 'C14' && x.features.contradiction === 1)).toBe(true);
    const scene = selectAdvices(
      content,
      req({ you: G, facts: twoSeers }, 'beginner', { sceneSimilarity: (id) => (id === 'V04' ? 1 : 0) }),
    );
    expect(scene.some((p) => p.advice.situationId === 'V04' && p.reasons.includes('話の流れ'))).toBe(true);
  });

  it('5分以内に出した文は減点し、5分たてば戻る', () => {
    const r = req({ you: G, facts: twoSeers });
    const first = selectAdvices(content, r)[0]!;
    const again = selectAdvices(content, {
      ...r,
      shown: [{ adviceId: first.advice.id, at: r.now - 60_000 }],
    });
    expect(again.map((p) => p.advice.id)).not.toContain(first.advice.id);
    const later = selectAdvices(content, {
      ...r,
      shown: [{ adviceId: first.advice.id, at: r.now - RECENT_MS }],
    });
    expect(later[0]!.advice.id).toBe(first.advice.id);
  });

  it('同じ入力とシードなら同じ結果。当てはまる状況がなければ何も出さない', () => {
    const r = req({ you: D, day: 3, facts: twoSeers }, 'intermediate');
    expect(selectAdvices(content, r)).toEqual(selectAdvices(content, r));
    expect(selectAdvices(content, req({ you: G, phase: 'setup', day: 0 }))).toEqual([]);
  });
});

describe('配信データの重み（ADV-07）', () => {
  it('rules.v1.json の adviceWeights と recentWindowMs を使える', async () => {
    const rules = (await import('../../../content/rules.v1.json')).default as unknown as {
      adviceWeights: AdviceRequest['weights'];
      recentWindowMs: number;
    };
    const r = req({ you: G, facts: twoSeers });
    const withRules = { ...r, weights: rules.adviceWeights!, recentMs: rules.recentWindowMs };
    expect(selectAdvices(content, withRules)).toEqual(selectAdvices(content, r));
    // 状況の一致だけを見る重みにすると、強い状況が選ばれる
    const onlySituation = selectAdvices(content, {
      ...r,
      weights: { situation: 1, similarity: 0, pendingAction: 0, contradiction: 0, recentlyShown: 0 },
    });
    expect(onlySituation[0]!.score).toBeGreaterThan(0);
    // 減点の時間を短くすると、1分前に出した文も戻る
    const first = selectAdvices(content, r)[0]!;
    const shown = [{ adviceId: first.advice.id, at: r.now - 60_000 }];
    expect(selectAdvices(content, { ...r, shown, recentMs: 30_000 })[0]!.advice.id).toBe(first.advice.id);
  });
});
