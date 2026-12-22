import { describe, expect, it } from 'vitest';
import cpuLines from '../../../../content/cpu-lines.v2.json';
import type { CpuLinesContent } from '../../content';
import { P } from '../../test-support/builders';
import { situationIds, type SituationCase } from '../../test-support/situations';
import type { Fact } from '../../types';

const sets = (cpuLines as CpuLinesContent).sets;
const { A, B, C, D, E, G, H, I } = P;
const ids = (c: SituationCase) => situationIds(sets, c).map((x) => x.id);
const find = (c: SituationCase, id: string) => situationIds(sets, c).find((x) => x.id === id);
const seerBlackOnD: Fact[] = [
  { kind: 'co', day: 1, by: A, role: 'seer' },
  { kind: 'divine', day: 1, by: A, target: D, result: 'black' },
];

describe('投票宣言（CPU-07）', () => {
  const vote = (target: typeof A) => ({ category: 'voteDeclare' as const, target, voteFor: target });
  it('通常・黒先・決選・最終日', () => {
    expect(ids({ self: G, intent: vote(H) })).toContain('L-047');
    expect(ids({ self: G, facts: seerBlackOnD, intent: vote(D) })[0]).toBe('L-049');
    expect(ids({ self: G, phase: 'runoff', intent: vote(H) })[0]).toBe('L-052');
    expect(ids({ self: G, intent: vote(H), events: { finalDay: true } })).toContain('L-053');
  });
  it('多数派に合わせる・投票先を変える・グレーから・ローラー', () => {
    const decl = (by: typeof A, target: typeof A): Fact => ({ kind: 'voteDeclare', day: 2, by, target });
    expect(ids({ self: G, facts: [decl(H, I), decl(B, I)], intent: vote(I) })).toContain('L-050');
    expect(ids({ self: G, facts: [decl(G, H)], intent: vote(I) })[0]).toBe('L-051');
    expect(ids({ self: G, intent: vote(H) })).toContain('L-054');
    expect(
      ids({
        self: G,
        facts: [
          { kind: 'co', day: 1, by: A, role: 'seer' },
          { kind: 'co', day: 1, by: E, role: 'seer' },
        ],
        intent: vote(E),
      }),
    ).toContain('L-055');
  });
  it('占い師は自分の白先を避けるよう言う（{対象} は白先）', () => {
    const facts: Fact[] = [
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'divine', day: 1, by: A, target: H, result: 'white' },
    ];
    expect(find({ self: A, facts, intent: vote(D) }, 'L-056')).toBeUndefined();
    const suspected: Fact[] = [...facts, { kind: 'relation', day: 2, from: I, to: H, type: 'suspect' }];
    expect(find({ self: A, facts: suspected, intent: vote(D) }, 'L-056')?.target).toBe(H);
  });
});

describe('進行提案（CPU-07）', () => {
  const prog = { category: 'proposeProgress' as const };
  it('グレラン・指定・ローラー・二人に絞る', () => {
    expect(ids({ self: G, intent: prog })).toContain('L-173');
    expect(find({ self: G, facts: seerBlackOnD, intent: prog }, 'L-174')?.target).toBe(D);
    expect(
      find(
        {
          self: G,
          facts: [
            { kind: 'co', day: 1, by: A, role: 'seer' },
            { kind: 'co', day: 1, by: E, role: 'seer' },
          ],
          intent: prog,
        },
        'L-175',
      )?.role,
    ).toBe('seer');
    const twoBlacks: Fact[] = [
      ...seerBlackOnD,
      { kind: 'co', day: 1, by: E, role: 'seer' },
      { kind: 'divine', day: 1, by: E, target: H, result: 'black' },
    ];
    const narrowed = find({ self: G, facts: twoBlacks, intent: prog }, 'L-181');
    expect(narrowed?.target).toBeDefined();
    expect(narrowed?.target2).toBeDefined();
  });
  it('初日の順番・白を進行役に・騎士は任せる・落ち着かせる', () => {
    expect(ids({ self: G, day: 1, intent: prog })).toContain('L-177');
    const white: Fact[] = [
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'divine', day: 1, by: A, target: H, result: 'white' },
    ];
    const k = {
      privateResults: [{ kind: 'divine' as const, day: 1, by: A, target: H, result: 'white' as const }],
    };
    expect(find({ self: A, facts: white, knowledge: k, intent: prog }, 'L-180')?.target).toBe(H);
    // 人狼は仲間でない人をみな人間と知っているが、公開の結果がない人を「白」とは言わない
    expect(ids({ self: D, intent: prog })).not.toContain('L-180');
    expect(ids({ self: G, intent: prog })).toContain('L-183');
    const heated: Fact[] = [B, C, D, E, H, I].map((from) => ({
      kind: 'relation',
      day: 2,
      from,
      to: G,
      type: 'suspect',
    }));
    expect(ids({ self: G, facts: heated, intent: prog })).toContain('L-184');
  });
});

describe('占い先希望（CPU-07）', () => {
  const req = { category: 'requestTarget' as const };
  it('怪しい人・自分・対抗の白先・ラインの片方', () => {
    expect(find({ self: G, intent: req }, 'L-195')).toBeDefined();
    expect(
      ids({
        self: G,
        facts: [{ kind: 'relation', day: 2, from: H, to: G, type: 'suspect' }],
        intent: req,
      })[0],
    ).toBe('L-197');
    const two: Fact[] = [
      { kind: 'co', day: 1, by: A, role: 'seer' },
      { kind: 'co', day: 1, by: E, role: 'seer' },
      { kind: 'divine', day: 1, by: E, target: I, result: 'white' },
    ];
    expect(find({ self: G, facts: two, intent: req }, 'L-198')).toMatchObject({ target: E, target2: I });
    const line: Fact[] = [{ kind: 'relation', day: 1, from: H, to: I, type: 'defend' }];
    expect(find({ self: G, facts: line, intent: req }, 'L-199')).toMatchObject({ target: H, target2: I });
  });
});
