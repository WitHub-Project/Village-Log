import { describe, expect, it } from 'vitest';
import rulesJson from '../../../content/rules.v1.json';
import type { RulesContent } from '@domain/content';
import { initialKnowledge } from '@domain/gm/deal';
import type { Assessment } from '@domain/inference/weights';
import { firstPlayers, logOf, P, regulationOf } from '@domain/test-support/builders';
import { playSolo, soloGame } from '@domain/test-support/solo';
import type { Fact, PlayerId, Role } from '@domain/types';
import { buildReview, reasonsOf, type ReviewInput } from './review';

const rules = rulesJson as unknown as RulesContent;
const NAMES: Record<string, string> = { A: 'あなた', B: 'アリス', C: 'タク', D: 'ミオ', E: 'ケイ' };

function small(facts: Fact[], winner?: 'village' | 'wolf'): ReviewInput {
  const players = firstPlayers(5);
  const roles: Record<PlayerId, Role> = {
    [P.A]: 'villager',
    [P.B]: 'seer',
    [P.C]: 'werewolf',
    [P.D]: 'madman',
    [P.E]: 'villager',
  };
  const knowledge = initialKnowledge(players, roles);
  return {
    players,
    names: NAMES,
    roles,
    you: P.A,
    log: logOf(facts),
    regulation: regulationOf({ werewolf: 1, seer: 1, madman: 1, villager: 2 }),
    knowledge: {
      ...knowledge,
      [P.B]: {
        ...knowledge[P.B]!,
        privateResults: [{ kind: 'divine', day: 1, by: P.B, target: P.C, result: 'black' }],
      },
    },
    rules,
    ...(winner ? { winner } : {}),
  };
}

describe('振り返り（APP-03）', () => {
  const game: Fact[] = [
    { kind: 'phase', day: 1, phase: 'day' },
    { kind: 'co', day: 1, by: P.B, role: 'seer' },
    { kind: 'divine', day: 1, by: P.B, target: P.C, result: 'black' },
    { kind: 'relation', day: 1, from: P.E, to: P.C, type: 'defend' },
    { kind: 'vote', day: 1, by: P.A, target: P.E, runoff: false },
    { kind: 'vote', day: 1, by: P.A, target: P.C, runoff: true },
    { kind: 'execute', day: 1, target: P.E },
    { kind: 'phase', day: 2, phase: 'day' },
    { kind: 'vote', day: 2, by: P.A, target: P.D, runoff: false },
  ];

  it('全員の役職・生死、あなたの投票が人狼に当たったか、勝敗', () => {
    const r = buildReview(small(game, 'village'));
    expect(r.players.map((p) => [p.name, p.role, p.team, p.alive, p.you])).toEqual([
      ['あなた', 'villager', 'village', true, true],
      ['アリス', 'seer', 'village', true, false],
      ['タク', 'werewolf', 'wolf', true, false],
      ['ミオ', 'madman', 'wolf', true, false],
      ['ケイ', 'villager', 'village', false, false],
    ]);
    expect(r.votes.map((v) => [v.day, v.runoff, v.target, v.targetRole, v.hit])).toEqual([
      [1, false, P.E, 'villager', false],
      [1, true, P.C, 'werewolf', true],
      [2, false, P.D, 'madman', false],
    ]);
    expect(r.hitRate).toBeCloseTo(1 / 3);
    expect(r.won).toBe(true);
    expect(buildReview(small(game, 'wolf')).won).toBe(false);
    expect(buildReview(small(game)).won).toBeUndefined();
  });

  it('日ごとの人狼度の推移（あなたと、村人陣営の CPU の平均）', () => {
    const r = buildReview(small(game));
    expect(r.days.map((d) => d.day)).toEqual([1, 2]);
    for (const d of r.days)
      for (const p of firstPlayers(5)) {
        expect(d.yours[p]).toBeGreaterThanOrEqual(0);
        expect(d.yours[p]).toBeLessThanOrEqual(1);
        expect(d.cpu[p]).toBeGreaterThanOrEqual(0);
      }
    // 本物の占い師（アリス）は人狼を知っているので、CPU の平均ではタクが高い
    expect(r.days[0]!.cpu[P.C]!).toBeGreaterThan(r.days[0]!.cpu[P.E]!);
    // 黒を出されたタクは、あなたの見立てでも上位
    expect(r.wolves).toEqual([expect.objectContaining({ player: P.C, rank: 1 })]);
  });

  it('根拠は配信データの定型で言い、関わる人の名前を入れる', () => {
    const input = small(game);
    const a = (evidence: Assessment['evidence'], status: Assessment['status'] = 'estimate') =>
      ({ wolf: 0.5, display: 0.5, madman: 0, status, evidence, logMultiplier: 0 }) as Assessment;
    expect(reasonsOf(a([{ feature: 'defendedBlack', count: 1, related: P.C }]), input)).toEqual([
      '黒を出されたタクさんを庇っている',
    ]);
    expect(
      reasonsOf(
        a([
          { feature: 'quiet', count: 1 },
          { feature: 'defendedBlack', count: 1, related: P.C },
          { feature: 'followerOnly', count: 1 },
        ]),
        input,
      ),
    ).toHaveLength(2);
    expect(reasonsOf(a([], 'confirmedBlack'), input)).toEqual(['結果から人狼と確定していた']);
    expect(reasonsOf(a([], 'confirmedWhite'), input)).toEqual(['結果から人間と確定していた']);
    expect(reasonsOf(undefined, input)).toEqual([]);
  });

  it('ソロの1ゲームを最後まで遊んだログから振り返りを作れる', () => {
    const run = soloGame({
      regulation: regulationOf({ werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 }),
      seed: 7,
      rounds: 3,
      yourRole: 'villager',
    });
    const { state } = playSolo(run.state, run.brain);
    const names = Object.fromEntries(state.players.map((p) => [p, String(p)])) as Record<PlayerId, string>;
    const r = buildReview({
      players: state.players,
      names,
      roles: state.secrets.roles,
      you: state.you,
      log: state.log,
      regulation: state.regulation,
      knowledge: state.secrets.knowledge,
      rules,
      winner: state.winner!,
    });
    expect(r.players).toHaveLength(9);
    expect(r.days.length).toBe(state.clock.day);
    expect(r.wolves).toHaveLength(2);
    for (const v of r.votes) expect(v.hit).toBe(state.secrets.roles[v.target] === 'werewolf');
    expect(r.won).toBe(state.winner === 'village');
  });
});
