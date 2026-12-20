import type { DictionariesContent, RulesContent } from '@domain/content';
import { initialKnowledge } from '@domain/gm/deal';
import { firstPlayers, regulationOf } from '@domain/test-support/builders';
import type { PlayerId, Role } from '@domain/types';
import { createWorkerClient } from '@workers/client';
import type { BrainApi } from '@workers/brain.worker';

/**
 * brain Worker の確認（WRK-02。tests/e2e/brain-worker.spec.ts が読む）。
 * 12人村で発言を1件ずつ入れ、手入力から推理の更新までの時間（仕様 10: 0.3秒以内）と、
 * 設計 5.1 の 4〜6 の各段の時間を測る。続けて入れたときは推理が最後の1回にまとまることも確かめる。
 */
const NAMES = [
  'あなた',
  'タク',
  'レン',
  'ガク',
  'ソウ',
  'ケイ',
  'ユウマ',
  'ハル',
  'ヒナ',
  'ルイ',
  'ミオ',
  'アリス',
];
const SCRIPT: [number, string][] = [
  [1, '占い師COします。レンさん白でした'],
  [3, '私も占い師です。ケイさん黒'],
  [5, '霊能COです'],
  [2, 'ケイさんが怪しいと思う'],
  [6, 'アリスさんに同意です'],
  [7, 'ガクさんはなぜ対抗したの？'],
  [3, 'ケイさんは人狼だと思います'],
  [8, 'レンさんに投票します'],
  [9, 'ソウさんを信じたい'],
  [10, 'まとめると、占い師は2人です'],
];

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;

async function run() {
  const [rules, dictionaries] = await Promise.all([
    fetch('/content/rules.v1.json').then((r) => r.json() as Promise<RulesContent>),
    fetch('/content/dictionaries.v1.json').then((r) => r.json() as Promise<DictionariesContent>),
  ]);
  const players = firstPlayers(12);
  const order: Role[] = [
    'villager',
    'seer',
    'werewolf',
    'werewolf',
    'medium',
    'werewolf',
    'knight',
    'madman',
    'villager',
    'villager',
    'villager',
    'villager',
  ];
  const roles = Object.fromEntries(players.map((p, i) => [p, order[i]!])) as Record<PlayerId, Role>;
  const client = createWorkerClient<BrainApi>(
    () => new Worker(new URL('../workers/brain.worker.ts', import.meta.url), { type: 'module' }),
  );
  await client.api.init({
    players,
    regulation: regulationOf({ werewolf: 3, seer: 1, medium: 1, knight: 1, madman: 1, villager: 5 }),
    knowledge: initialKnowledge(players, roles)[players[0]!]!,
    names: players.map((id, i) => ({ id, name: NAMES[i]! })),
    dictionary: dictionaries.entries,
    weights: {
      features: rules.features,
      hiddenRoleWeights: rules.hiddenRoleWeights,
      lineWeights: rules.lineWeights,
      displayStep: rules.displayStep,
    },
    contradictions: rules.contradictions,
  });
  await client.api.inferNow();

  const total: number[] = [];
  const understand: number[] = [];
  const record: number[] = [];
  const infer: number[] = [];
  let facts = 0;
  for (const [i, [seat, text]] of SCRIPT.entries()) {
    const t0 = performance.now();
    const r = await client.api.input({ text, speaker: players[seat]!, day: 1 }, i, `u${i}`);
    const d = await client.api.inferNow();
    total.push(performance.now() - t0);
    understand.push(r.ms.understand);
    record.push(r.ms.record);
    infer.push(d.ms);
    facts += r.entries.length;
  }

  // 続けて入れる: 推理は最後の1回だけ
  const burst = await Promise.all(
    [0, 1, 2, 3].map(async (i) => {
      await client.api.input({ text: 'ケイさんが怪しい', speaker: players[11]!, day: 1 }, 100 + i);
      return client.api.infer();
    }),
  );
  const log = await client.api.log();
  client.terminate();

  const out = document.querySelector('#results')!;
  out.textContent = JSON.stringify({
    inputs: SCRIPT.length,
    facts,
    logLength: log.length,
    medianTotalMs: median(total),
    maxTotalMs: Math.max(...total),
    medianUnderstandMs: median(understand),
    medianRecordMs: median(record),
    medianInferMs: median(infer),
    burstComputed: burst.filter((b) => b !== undefined).length,
  });
  out.setAttribute('data-done', 'true');
}

void run().catch((e: unknown) => {
  const out = document.querySelector('#results')!;
  out.textContent = JSON.stringify({ error: e instanceof Error ? e.message : String(e) });
  out.setAttribute('data-done', 'true');
});
