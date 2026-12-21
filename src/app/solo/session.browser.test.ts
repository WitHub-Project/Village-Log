import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { CpuLinesContent, PersonalitiesContent, RulesContent } from '@domain/content';
import type { CpuProfile } from '@domain/cpu';
import { regulationOf } from '@domain/test-support/builders';
import { gameId, type PlayerId } from '@domain/types';
import { ruleClassifier } from '@domain/utterance/classify';
import { understandUtterance } from '@domain/utterance/understand';
import { createWorkerClient } from '@workers/client';
import type { CpuApi } from '@workers/cpu.worker';
import { createSecretVault } from '@storage/secret-vault';
import { openDb, type VillageLogDb } from '@storage/schema';
import { soloStatsTable } from '../stats/solo-stats';
import { SoloSession, type CpuPort, type NewSoloGame } from './session';

let cpuLines: CpuLinesContent;
let personalities: PersonalitiesContent;
let rules: RulesContent;
beforeAll(async () => {
  const get = async <T>(p: string) => (await (await fetch(`/content/${p}`)).json()) as T;
  [cpuLines, personalities, rules] = await Promise.all([
    get<CpuLinesContent>('cpu-lines.v2.json'),
    get<PersonalitiesContent>('personalities.v1.json'),
    get<RulesContent>('rules.v1.json'),
  ]);
});

const opened: VillageLogDb[] = [];
const terminators: (() => void)[] = [];
afterEach(async () => {
  for (const t of terminators.splice(0)) t();
  for (const d of opened.splice(0)) {
    d.close();
    await d.delete();
  }
});

const NAMES = ['あなた', 'アリス', 'ユウマ', 'ハナ', 'タク', 'レン', 'ミオ', 'ケイ', 'ルイ'];

function cpuWorker(): CpuPort & { prefetched: number } {
  const client = createWorkerClient<CpuApi>(
    () => new Worker(new URL('../../workers/cpu.worker.ts', import.meta.url), { type: 'module' }),
  );
  terminators.push(() => client.terminate());
  const port = {
    prefetched: 0,
    init: (s: Parameters<CpuPort['init']>[0]) => client.api.init(s),
    step: async (d: Parameters<CpuPort['step']>[0], c: Parameters<CpuPort['step']>[1]) => {
      const r = await client.api.step(d, c);
      if (r.prefetched) port.prefetched++;
      return r;
    },
    prefetch: (d: Parameters<CpuPort['prefetch']>[0]) => client.api.prefetch(d),
    mateWishes: (d: Parameters<CpuPort['mateWishes']>[0], c: Parameters<CpuPort['mateWishes']>[1]) =>
      client.api.mateWishes(d, c),
    discard: () => client.api.discard(),
  };
  return port;
}

function game(seed: number): NewSoloGame {
  const profiles: Record<PlayerId, CpuProfile> = {};
  NAMES.slice(1).forEach((_, i) => {
    const params = personalities.personalities[i % personalities.personalities.length]!;
    profiles[`p${i + 2}` as PlayerId] = { personality: params.id, params, gender: i % 2 ? 'female' : 'male' };
  });
  return {
    id: gameId(`solo-${seed}`),
    regulation: regulationOf({ werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 }),
    difficulty: 'normal',
    names: NAMES,
    seed,
    rounds: 3,
    yourRole: 'villager',
    cpu: {
      profiles,
      sets: cpuLines.sets,
      view: { features: rules.features, hiddenRoleWeights: rules.hiddenRoleWeights },
    },
  };
}

describe('app/solo（APP-02）', () => {
  it('固定シードで1戦を最後まで。画面には公開の状態だけ、保存は事実と暗号化した秘匿状態、終わったら公開と戦績', async () => {
    const db = await openDb(`solo-${crypto.randomUUID()}`);
    opened.push(db);
    const vault = createSecretVault(db);
    const cpu = cpuWorker();
    let t = 1_000;
    const session = await SoloSession.create(
      {
        db,
        vault,
        cpu,
        versions: { app: 't', engine: '1', content: 't', aiCore: 'fake' },
        now: () => t++,
        wait: () => Promise.resolve(),
      },
      game(7),
    );
    // 進行中の秘匿状態は暗号化して置く
    const sealed = await db.gameSecrets.where('gameId').equals(gameId('solo-7')).toArray();
    expect(sealed.length).toBe(5);
    expect(sealed.every((s) => 'iv' in s)).toBe(true);
    const seenViews: string[] = [];
    const unsubscribe = session.view.subscribe((v) => seenViews.push(JSON.stringify(v)));
    let said = false;
    await session.advance();
    for (let guard = 0; guard < 500; guard++) {
      const v = session.view.value;
      const w = v.awaiting;
      if (w.kind === 'ended') break;
      if (w.kind === 'talk') {
        if (!said) {
          said = true;
          await session.say([{ fact: { kind: 'nonCo', day: v.day, by: v.you } }]);
        } else await session.nextRound();
      } else if (w.kind === 'vote') await session.vote(w.candidates[0]!);
      else if (w.kind === 'night') await session.night(w.candidates[0]!);
      else await session.advance();
    }
    unsubscribe();
    const end = session.view.value;
    expect(end.awaiting.kind).toBe('ended');
    expect(end.winner).toMatch(/village|wolf/);
    expect(Object.keys(end.revealedRoles ?? {})).toHaveLength(9);
    expect(end.utterances.length).toBeGreaterThan(5);
    expect(end.log.some((e) => e.fact.kind === 'nonCo' && 'by' in e.fact && e.fact.by === end.you)).toBe(
      true,
    );
    // 先読みが使われた
    expect(cpu.prefetched).toBeGreaterThan(0);

    // 画面に渡した状態に、ほかの人の本当の役職や知識は入っていない（終わるまで）
    for (const json of seenViews.filter((j) => !j.includes('"revealedRoles"'))) {
      expect(json).not.toContain('"secrets"');
      expect(json).not.toContain('"nightActions"');
      expect(json).not.toContain('"wolfMates"'); // あなたは村人
    }

    // 保存: 事実はすべて、秘匿状態は暗号化、終了・戦績・役職の公開
    expect(await db.facts.where('gameId').equals(end.gameId).count()).toBe(end.log.length);
    const secrets = await db.gameSecrets.where('gameId').equals(end.gameId).toArray();
    expect(secrets.map((s) => s.kind).sort()).toEqual([
      'knowledge',
      'nightActions',
      'roles',
      'seed',
      'soloState',
    ]);
    // 終わったので開いて置き直してある（STO-02）
    expect(secrets.every((s) => 'plain' in s)).toBe(true);
    const saved = await db.games.get(end.gameId);
    expect(saved).toMatchObject({ status: 'ended', winner: end.winner, difficulty: 'normal' });
    const players = await db.players.where('gameId').equals(end.gameId).toArray();
    expect(players.every((p) => p.role !== undefined)).toBe(true);
    const stats = (await soloStatsTable(db)).find((r) => r.role === 'villager' && r.difficulty === 'normal');
    expect(stats).toMatchObject({ games: 1, wins: end.winner === 'village' ? 1 : 0 });
    expect(await db.utterances.where('gameId').equals(end.gameId).count()).toBe(end.utterances.length);
  }, 120_000);

  it('自由入力は分類して確定の事実を足し、確信度の低いものは確認待ちで返す', async () => {
    const db = await openDb(`solo-${crypto.randomUUID()}`);
    opened.push(db);
    let t = 0;
    const names = NAMES.map((name, i) => ({ id: `p${i + 1}` as PlayerId, name }));
    const s = await SoloSession.create(
      {
        db,
        vault: createSecretVault(db),
        cpu: cpuWorker(),
        versions: { app: 't', engine: '1', content: 't', aiCore: 'fake' },
        now: () => t++,
        wait: () => Promise.resolve(),
        understand: (req) => understandUtterance({ ...req, names }, ruleClassifier()),
      },
      game(13),
    );
    await s.advance();
    expect(s.view.value.awaiting.kind).toBe('talk');
    const r = await s.sayText('タクさんに投票します');
    expect(r.said.map((f) => f.fact.kind)).toContain('voteDeclare');
    const log = s.view.value.log;
    expect(
      log.some((e) => e.fact.kind === 'voteDeclare' && 'target' in e.fact && e.fact.target === 'p5'),
    ).toBe(true);
    // 声でスワイプした席は質問の相手になる（UX-02）
    const asked = await s.sayText('どう思いますか', { swipeTarget: 'p3' as PlayerId });
    expect(asked.understanding.target).toBe('p3');
    expect(asked.pending.map((p) => p.fact)).toContainEqual(
      expect.objectContaining({ kind: 'relation', to: 'p3', type: 'question' }),
    );
    await expect(
      SoloSession.create(
        {
          db,
          vault: createSecretVault(db),
          cpu: cpuWorker(),
          versions: { app: 't', engine: '1', content: 't', aiCore: 'f' },
          now: () => 0,
        },
        { ...game(14), id: gameId('no-understand') },
      ).then((x) => x.sayText('こんにちは')),
    ).rejects.toThrow('自由入力');
  }, 60_000);

  it('再読み込みのあと、保存した状態から再開して最後まで進められる（UI-05）', async () => {
    const db = await openDb(`solo-${crypto.randomUUID()}`);
    opened.push(db);
    let t = 0;
    const deps = () => ({
      db,
      vault: createSecretVault(db),
      cpu: cpuWorker(),
      versions: { app: 't', engine: '1', content: 't', aiCore: 'fake' },
      now: () => t++,
      wait: () => Promise.resolve(),
    });
    const g = { ...game(21), mode: 'practice' as const };
    const first = await SoloSession.create(deps(), g);
    expect((await db.games.get(g.id))?.mode).toBe('practice');
    await first.advance();
    await first.say([{ fact: { kind: 'nonCo', day: first.view.value.day, by: first.view.value.you } }]);
    await first.nextRound();
    const before = first.view.value;

    // 別の Worker と保存したものだけから再開する
    const again = await SoloSession.resume(deps(), g);
    expect(again).toBeDefined();
    const v = again!.view.value;
    expect(v.day).toBe(before.day);
    expect(v.round).toBe(before.round);
    expect(v.log.length).toBe(before.log.length);
    expect(v.yourRole).toBe(before.yourRole);
    expect(v.utterances.map((u) => u.text)).toEqual(before.utterances.map((u) => u.text));
    for (let guard = 0; guard < 500; guard++) {
      const w = again!.view.value.awaiting;
      if (w.kind === 'ended') break;
      if (w.kind === 'talk') await again!.nextRound();
      else if (w.kind === 'vote') await again!.vote(w.candidates[0]!);
      else if (w.kind === 'night') await again!.night(w.candidates[0]!);
      else await again!.advance();
    }
    expect(again!.view.value.awaiting.kind).toBe('ended');
    // 発言の ID は重ならない（再開の前の分を上書きしない）
    expect(await db.utterances.where('gameId').equals(g.id).count()).toBe(
      again!.view.value.utterances.length,
    );
    // 状態が保存されていないゲームは再開できない
    expect(await SoloSession.resume(deps(), { ...g, id: gameId('never-saved') })).toBeUndefined();
  }, 120_000);

  it('1手の途中で閉じて事実と状態の片方だけが保存されていても、再開して先へ進める', async () => {
    const db = await openDb(`solo-${crypto.randomUUID()}`);
    opened.push(db);
    let t = 0;
    const deps = () => ({
      db,
      vault: createSecretVault(db),
      cpu: cpuWorker(),
      versions: { app: 't', engine: '1', content: 't', aiCore: 'fake' },
      now: () => t++,
      wait: () => Promise.resolve(),
    });
    const g = game(23);
    const first = await SoloSession.create(deps(), g);
    await first.advance();
    await first.nextRound();
    const log = first.view.value.log;
    const facts = () => db.facts.where('gameId').equals(g.id).toArray();
    const last = (await facts()).at(-1)!;

    // 事実だけが先に保存された（状態にない事実がある）
    await db.facts.add({ ...last, seq: undefined as never, id: 'zz-extra' as never });
    // 状態にあるのに保存されていない事実がある
    await db.facts.delete(last.seq!);

    const again = (await SoloSession.resume(deps(), g))!;
    expect((await facts()).map((f) => f.id)).toEqual(log.map((e) => e.id));
    await again.nextRound();
    expect(again.view.value.log.length).toBeGreaterThan(log.length);
    expect((await facts()).map((f) => f.id)).toEqual(again.view.value.log.map((e) => e.id));
  }, 60_000);

  it('同じシードなら同じ進行になる', async () => {
    const run = async () => {
      const db = await openDb(`solo-${crypto.randomUUID()}`);
      opened.push(db);
      let t = 0;
      const s = await SoloSession.create(
        {
          db,
          vault: createSecretVault(db),
          cpu: cpuWorker(),
          versions: { app: 't', engine: '1', content: 't', aiCore: 'fake' },
          now: () => t++,
          wait: () => Promise.resolve(),
        },
        game(11),
      );
      await s.advance();
      for (let i = 0; i < 6 && s.view.value.awaiting.kind === 'talk'; i++) await s.nextRound();
      return s.view.value.utterances.map((u) => `${u.speaker}:${u.lineId}`);
    };
    expect(await run()).toEqual(await run());
  }, 60_000);
});
