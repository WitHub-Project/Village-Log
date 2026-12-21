import { describe, expect, it } from 'vitest';
import { initialKnowledge } from '@domain/gm/deal';
import { firstPlayers, P, regulationOf } from '@domain/test-support/builders';
import {
  SPEC_CONTRADICTIONS,
  SPEC_FEATURE_MULTIPLIERS,
  SPEC_HIDDEN_ROLE_WEIGHTS,
} from '@domain/test-support/rules';
import type { PlayerId, Role } from '@domain/types';
import { BrainCore, coalesce, diffSummary, type BrainSetup, type InferenceSummary } from './brain-core';

const players = firstPlayers(9);
const nine = regulationOf({ werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 });
const ROLE_ORDER: Role[] = [
  'villager',
  'seer',
  'medium',
  'knight',
  'werewolf',
  'werewolf',
  'madman',
  'villager',
  'villager',
];
const roles = Object.fromEntries(players.map((p, i) => [p, ROLE_ORDER[i]!])) as Record<PlayerId, Role>;
const names = ['あなた', 'アリス', 'ユウマ', 'ハナ', 'タク', 'レン', 'ミオ', 'ケイ', 'ルイ'].map(
  (name, i) => ({
    id: players[i]!,
    name,
  }),
);
const setup = (): BrainSetup => ({
  players,
  regulation: nine,
  knowledge: initialKnowledge(players, roles)[P.A]!,
  names,
  dictionary: [{ kind: 'role', from: ['占い'], to: '占い師' }],
  weights: { features: SPEC_FEATURE_MULTIPLIERS, hiddenRoleWeights: SPEC_HIDDEN_ROLE_WEIGHTS },
  contradictions: SPEC_CONTRADICTIONS,
});
const kinds = (core: BrainCore) => core.factLog.map((e) => e.fact.kind);

describe('brain Worker の中身（WRK-02）', () => {
  it('発言から事実を作って足し、推理の変化だけを返す', async () => {
    const core = new BrainCore(setup());
    expect(Object.keys(core.infer().value.wolf)).toHaveLength(9); // 初回は全員
    const u = await core.understand({ text: '占いCOします。タクさん黒でした', speaker: P.B, day: 1 });
    expect(u.value.declarations.map((d) => d.fact.kind)).toEqual(['co', 'divine']);
    const r = core.record(u.value, 10, 'u1');
    expect(r.value.map((e) => [e.fact.kind, e.status, e.sourceUtteranceId])).toEqual([
      ['talk', 'confirmed', 'u1'],
      ['co', 'confirmed', 'u1'],
      ['divine', 'confirmed', 'u1'],
    ]);
    const delta = core.infer().value;
    expect(delta.logLength).toBe(3);
    expect(delta.wolf[P.E]).toBeDefined(); // 黒を出されたタクは変わる
    // 何も足さなければ変化なし
    const none = core.infer().value;
    expect(none.wolf).toEqual({});
    expect(none.addedFindings).toEqual([]);
    expect(none.claimTruth).toBeUndefined();
    expect(none.lines).toBeUndefined();
  });

  it('音声認識の信頼度が0.9未満なら、それを超える確信度の事実は確認待ちにする（REAL-05）', async () => {
    const core = new BrainCore(setup());
    const sure = await core.understand({ text: '占い師COします', speaker: P.B, day: 1, heard: 0.95 });
    expect(sure.value.facts.map((f) => [f.fact.kind, f.status])).toContainEqual(['co', 'confirmed']);
    const unsure = await core.understand({ text: '占い師COします', speaker: P.B, day: 1, heard: 0.7 });
    expect(unsure.value.facts.map((f) => [f.fact.kind, f.status, f.confidence])).toEqual([
      ['talk', 'confirmed', 1],
      ['co', 'pending', 0.7],
    ]);
  });

  it('手入力の事実は確定で、ログの続きの ID で足す（REAL-06）', async () => {
    const core = new BrainCore(setup());
    core.record((await core.understand({ text: '占い師COします', speaker: P.B, day: 1 })).value, 1);
    const n = core.factLog.length;
    const added = core.addFacts(
      [
        { kind: 'execute', day: 1, target: P.C },
        { kind: 'attack', day: 2, target: P.D },
      ],
      5,
    );
    expect(added.map((e) => [e.id, e.status, e.confidence])).toEqual([
      [`f${n + 1}`, 'confirmed', 1],
      [`f${n + 2}`, 'confirmed', 1],
    ]);
    expect(core.factLog).toHaveLength(n + 2);
  });

  it('次の話者候補: 名指しされた人を先に、続いて席順の次（設計 10.2）', async () => {
    const core = new BrainCore(setup());
    expect(core.nextSpeakers(P.B, 1)).toHaveLength(1); // 名指しがなければ席順の次だけ
    core.record(
      (await core.understand({ text: 'タクさんが怪しい、怪しい、疑っている、怪しい', speaker: P.B, day: 1 }))
        .value,
      1,
    );
    const next = core.nextSpeakers(P.B, 1);
    expect(next).toHaveLength(2);
    expect(next[0]).toBe(P.E);
  });

  it('話者が未定の発言は事実にしない。対抗が出ると矛盾が足され、取り消すと消える', async () => {
    const core = new BrainCore(setup());
    expect((await core.understand({ text: '占い師です', day: 1 })).value.facts).toEqual([]);
    core.record((await core.understand({ text: '占い師です', speaker: P.B, day: 1 })).value, 1);
    core.infer();
    const counter = core.record(
      (await core.understand({ text: '私も占い師です', speaker: P.H, day: 1 })).value,
      2,
    ).value;
    const added = core.infer().value;
    expect({ ids: added.addedFindings.map((f) => f.id), log: kinds(core) }).toEqual({
      ids: ['C-01'],
      log: ['talk', 'co', 'talk', 'co'],
    });
    const co = counter.find((e) => e.fact.kind === 'co')!;
    core.retract(co.id, 3);
    expect(core.infer().value.removedFindings.map((f) => f.id)).toEqual(['C-01']);
  });

  it('確認待ちを確定・却下でき、再開のときはログから作り直す', () => {
    const core = new BrainCore(setup());
    const entries = core.record(
      {
        facts: [
          { fact: { kind: 'co', day: 1, by: P.B, role: 'seer' }, confidence: 0.6, status: 'pending' },
          { fact: { kind: 'co', day: 1, by: P.C, role: 'seer' }, confidence: 0.6, status: 'pending' },
        ],
      },
      1,
    ).value;
    expect(entries.map((e) => e.status)).toEqual(['pending', 'pending']);
    core.setStatus(entries[0]!.id, 'confirmed');
    core.setStatus(entries[1]!.id, 'rejected');
    expect(core.factLog.map((e) => e.status)).toEqual(['confirmed', 'rejected']);
    core.appendEntries([]);
    const resumed = new BrainCore({ ...setup(), log: core.factLog });
    expect(resumed.factLog).toEqual(core.factLog);
    expect(resumed.infer().value.claimTruth).toEqual(core.infer().value.claimTruth);
  });

  it('短い間に続いた推理の依頼は最後の1回にまとめる', async () => {
    let calls = 0;
    const run = coalesce(() => ++calls, 5);
    expect(await Promise.all([run(), run(), run()])).toEqual([undefined, undefined, 1]);
    expect(await run()).toBe(2);
  });

  it('あなたの知識を入れ替えると推理に効く（ソロで結果が増えたとき）', () => {
    // あなたが占い師（B）として、E を黒と知る前と後
    const seer = { ...initialKnowledge(players, roles)[P.B]! };
    const core = new BrainCore({ ...setup(), knowledge: seer });
    const before = core.infer().value.wolf[P.E]?.display ?? 0;
    core.setKnowledge({
      ...seer,
      privateResults: [{ kind: 'divine', day: 1, by: P.B, target: P.E, result: 'black' }],
    });
    const after = core.summary === undefined ? 0 : core.infer().value.wolf[P.E]?.display;
    expect(after).toBe(1);
    expect(before).toBeLessThan(1);
  });

  it('変化の比べ方: 前回がなければ全部、同じなら空', () => {
    const s = {
      wolf: { A: 0.3 },
      status: { A: 'gray' },
      claimTruth: {},
      findings: [],
      lines: [],
      zero: false,
      insufficient: false,
    } as unknown as InferenceSummary;
    const t = { ...s, wolf: { A: 0.35 } } as unknown as InferenceSummary;
    expect(Object.keys(diffSummary(undefined, s, 0).wolf)).toEqual(['A']);
    expect(diffSummary(s, s, 0).wolf).toEqual({});
    expect(diffSummary(s, t, 0).wolf).toEqual({ A: { display: 0.35, status: 'gray' } });
  });
});
