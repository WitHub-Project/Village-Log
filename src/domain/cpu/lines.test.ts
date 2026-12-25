import { describe, expect, it } from 'vitest';
import cpuLines from '../../../content/cpu-lines.v2.json';
import type { CpuLinesContent, CpuLineSet } from '../content';
import { P } from '../test-support/builders';
import { testRng } from '../test-support/rng';
import type { PlayerId } from '../types';
import type { CpuIntent } from './intent';
import { chooseLine, lineFor, OTHERS_PENALTY, recencyPenalty } from './lines';
import type { SituationCandidate } from './situations';

const sets = (cpuLines as CpuLinesContent).sets;
const set = (id: string): CpuLineSet => sets.find((s) => s.id === id)!;
const { A, B, G, H } = P;
const names: Record<PlayerId, string> = { [A]: 'アリス', [B]: 'ボブ', [G]: 'ゴロウ', [H]: 'ハナ' };
const nameOf = (p: PlayerId) => names[p] ?? p;
const cand = (
  id: string,
  strength: number,
  extra: Partial<SituationCandidate['match']> = {},
): SituationCandidate => ({
  set: set(id),
  match: { strength, ...extra },
  fallback: false,
});
const intent = (extra: Partial<CpuIntent>): CpuIntent => ({
  self: A,
  mustSpeak: false,
  category: 'roleCo',
  utterance: 'co',
  ...extra,
});

describe('性格×性別で1文', () => {
  it('兼用の文と、男女で分かれた文', () => {
    expect(lineFor(set('L-001').lines, 'calm', 'male')?.gender).toBe('any');
    const bold = set('L-001').lines;
    expect(lineFor(bold, 'bold', 'male')?.id).toMatch(/-M$/);
    expect(lineFor(bold, 'bold', 'female')?.id).toMatch(/-F$/);
  });
});

describe('セリフの選択', () => {
  const seerCo = intent({
    claimRole: 'seer',
    result: { kind: 'divine', target: G, color: 'white' },
    target: G,
  });
  it('状況の強いセットを選び、名前を差し込む', () => {
    const line = chooseLine({
      intent: seerCo,
      candidates: [cand('L-031', 0.5), cand('L-015', 1)],
      personality: 'calm',
      gender: 'female',
      rng: testRng(1),
      nameOf,
    })!;
    expect(line).toMatchObject({ setId: 'L-015', lineId: 'L-015-A', mentions: [G], utterance: 'co' });
    expect(line.text).toBe('占い師です。初日は' + 'ゴロウさんを占って、白でした');
  });
  it('対象2・色を差し込む', () => {
    const medium = intent({
      category: 'resultReport',
      utterance: 'mediumReport',
      claimRole: 'medium',
      result: { kind: 'medium', target: G, color: 'black' },
      target: G,
    });
    const line = chooseLine({
      intent: medium,
      candidates: [cand('L-019', 1)],
      personality: 'calm',
      gender: 'male',
      rng: testRng(1),
      nameOf,
    })!;
    expect(line.text).toBe('霊能者です。昨日のゴロウさんは黒でした');
    const two = chooseLine({
      intent: medium,
      candidates: [cand('L-044', 0.9, { target2: H })],
      personality: 'calm',
      gender: 'male',
      rng: testRng(1),
      nameOf,
    })!;
    expect(two.text).toContain('ハナ');
    expect(two.mentions).toEqual([G, H]);
  });
  it('埋まらない欄のあるセットは飛ばす', () => {
    const noTarget = intent({ claimRole: 'seer' });
    const line = chooseLine({
      intent: noTarget,
      candidates: [cand('L-015', 1), cand('L-018', 0.8)],
      personality: 'calm',
      gender: 'male',
      rng: testRng(1),
      nameOf,
    })!;
    expect(line.setId).toBe('L-018');
    expect(
      chooseLine({
        intent: noTarget,
        candidates: [cand('L-015', 1)],
        personality: 'calm',
        gender: 'male',
        rng: testRng(1),
        nameOf,
      }),
    ).toBeUndefined();
  });
  it('最近使ったセットは減点する', () => {
    const c = [cand('L-031', 0.5), cand('L-034', 0.6)];
    const white = intent({
      category: 'resultReport',
      utterance: 'divineReport',
      result: { kind: 'divine', target: G, color: 'white' },
      target: G,
    });
    expect(
      chooseLine({
        intent: white,
        candidates: c,
        personality: 'calm',
        gender: 'male',
        rng: testRng(1),
        nameOf,
      })!.setId,
    ).toBe('L-034');
    expect(
      chooseLine({
        intent: white,
        candidates: c,
        personality: 'calm',
        gender: 'male',
        rng: testRng(1),
        nameOf,
        penaltyOf: (id) => (id === 'L-034' ? recencyPenalty(0) : 0),
      })!.setId,
    ).toBe('L-031');
    expect(recencyPenalty(undefined)).toBe(0);
    expect(recencyPenalty(0)).toBe(0.6);
    expect(recencyPenalty(30)).toBeCloseTo(0.3, 12);
    expect(recencyPenalty(6, OTHERS_PENALTY)).toBeCloseTo(0.15, 12);
    // その人の好みは、強さに足す
    expect(
      chooseLine({
        intent: white,
        candidates: c,
        personality: 'calm',
        gender: 'male',
        rng: testRng(1),
        nameOf,
        tastes: { 'L-031': 0.2 },
      })!.setId,
    ).toBe('L-031');
    // 使わない文を指定すると、ほかの候補から選ぶ
    expect(
      chooseLine({
        intent: white,
        candidates: c,
        personality: 'calm',
        gender: 'male',
        rng: testRng(1),
        nameOf,
        skip: (id, mentions) => id === 'L-034' && mentions.length > 0,
      })!.setId,
    ).toBe('L-031');
  });
  it('同点は乱数で決まり、同じ乱数なら同じ文', () => {
    const c = [cand('L-031', 0.5), cand('L-036', 0.5)];
    const any = intent({
      category: 'resultReport',
      utterance: 'divineReport',
      result: { kind: 'divine', target: G, color: 'white' },
      target: G,
    });
    const ids = new Set(
      Array.from(
        { length: 20 },
        (_, s) =>
          chooseLine({
            intent: any,
            candidates: c,
            personality: 'calm',
            gender: 'male',
            rng: testRng(s),
            nameOf,
          })!.setId,
      ),
    );
    expect(ids.size).toBe(2);
    const a = chooseLine({
      intent: any,
      candidates: c,
      personality: 'calm',
      gender: 'male',
      rng: testRng(7),
      nameOf,
    });
    expect(
      chooseLine({
        intent: any,
        candidates: c,
        personality: 'calm',
        gender: 'male',
        rng: testRng(7),
        nameOf,
      }),
    ).toEqual(a);
  });
  it('セットの状況タグで発言の分類が決まる（CO撤回）', () => {
    const line = chooseLine({
      intent: intent({ utterance: 'coWithdraw' }),
      candidates: [cand('L-025', 1)],
      personality: 'bold',
      gender: 'female',
      rng: testRng(1),
      nameOf,
    })!;
    expect(line.utterance).toBe('coWithdraw');
  });
});
