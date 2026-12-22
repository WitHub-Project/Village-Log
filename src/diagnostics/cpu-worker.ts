import { isAlive } from '@domain/board/board';
import type { CpuLinesContent } from '@domain/content';
import { createCpuBrain, type CpuProfile } from '@domain/cpu';
import { apply, awaiting, boardOf, startSolo, type SoloCommand, type SoloState } from '@domain/gm/engine';
import { firstPlayers, regulationOf } from '@domain/test-support/builders';
import {
  SPEC_FEATURE_MULTIPLIERS,
  SPEC_HIDDEN_ROLE_WEIGHTS,
  specPersonality,
} from '@domain/test-support/rules';
import { scriptedCommand } from '@domain/test-support/solo';
import { PERSONALITIES, type PlayerId } from '@domain/types';
import { createRng } from '@app/shared/rng';
import { createWorkerClient } from '@workers/client';
import type { CpuApi, SoloStateData } from '@workers/cpu.worker';

/**
 * cpu Worker の確認（WRK-03。tests/e2e/cpu-worker.spec.ts が読む）。
 * 同じシードのゲームを、メインスレッドと Worker で進めて一致を確かめ、1発言と夜の時間を測る。
 * Worker 側は発言のたびに先読みし、ときどきあなたが話して先読みを捨てる。
 */
const regulation = regulationOf(
  { werewolf: 3, seer: 1, medium: 1, knight: 1, madman: 1, villager: 5 },
  { firstNightSeer: 'random-white' },
);
const VIEW = { features: SPEC_FEATURE_MULTIPLIERS, hiddenRoleWeights: SPEC_HIDDEN_ROLE_WEIGHTS };

function profilesFor(players: readonly PlayerId[], seed: number): Record<PlayerId, CpuProfile> {
  const out: Record<PlayerId, CpuProfile> = {};
  players.slice(1).forEach((p, i) => {
    const personality = PERSONALITIES[(i + seed) % 4]!;
    out[p] = {
      personality,
      params: specPersonality(personality),
      gender: (i + seed) % 2 ? 'female' : 'male',
    };
  });
  return out;
}

/** あなたが話すか（生きているあいだ、ラウンド1の始めに一言。先読みを捨てる場面を作る）。 */
const youSpeak = (s: SoloState): SoloCommand | undefined =>
  awaiting(s).kind === 'talk' && s.round === 1 && s.spoken === 0 && isAlive(boardOf(s), s.you)
    ? { type: 'say', facts: [{ fact: { kind: 'talk', day: s.clock.day, by: s.you, mentions: [] } }] }
    : undefined;

async function run() {
  const seed = 11;
  const res = await fetch('/content/cpu-lines.v2.json');
  const sets = ((await res.json()) as CpuLinesContent).sets;
  const players = firstPlayers(12);
  const profiles = profilesFor(players, seed);
  const names = Object.fromEntries(players.map((p) => [p, `P${p}`]));
  const setup = { players, you: players[0]!, regulation, seed, rng: createRng, rounds: 4 };

  // メインスレッド
  const local = createCpuBrain({ profiles, sets, view: VIEW, difficulty: 'hard', nameOf: (p) => names[p]! });
  let a = startSolo(setup);
  for (let i = 0; i < 3000; i++) {
    const c = youSpeak(a) ?? scriptedCommand(a);
    if (!c) break;
    a = apply(a, c, local);
    if (c.type === 'say') a = apply(a, scriptedCommand(a)!, local);
  }

  // Worker
  const client = createWorkerClient<CpuApi>(
    () => new Worker(new URL('../workers/cpu.worker.ts', import.meta.url), { type: 'module' }),
  );
  await client.api.init({ profiles, sets, view: VIEW, difficulty: 'hard', names });
  const { rng: _rng, ...data0 } = startSolo(setup);
  let b: SoloStateData = data0;
  const lineMs: number[] = [];
  const nightMs: number[] = [];
  let prefetchUsed = 0;
  let utterances = 0;
  const asState = (d: SoloStateData): SoloState => ({ ...d, rng: createRng });
  for (let i = 0; i < 3000; i++) {
    const s = asState(b);
    if (awaiting(s).kind === 'talk') await client.api.prefetch(b);
    const say = youSpeak(s);
    const c = say ?? scriptedCommand(s);
    if (!c) break;
    const phase = s.clock.phase;
    const r = await client.api.step(b, c);
    b = r.state;
    utterances += r.utterances.length;
    if (c.type === 'nextLine') {
      lineMs.push(r.ms);
      if (r.prefetched) prefetchUsed++;
    }
    if (phase === 'night' && c.type === 'advance') nightMs.push(r.ms);
    if (say) {
      const r2 = await client.api.step(b, scriptedCommand(asState(b))!);
      b = r2.state;
      utterances += r2.utterances.length;
      lineMs.push(r2.ms);
    }
  }
  client.terminate();

  const out = document.querySelector('#results')!;
  out.textContent = JSON.stringify({
    sameLog: JSON.stringify(a.log) === JSON.stringify(b.log),
    ended: b.clock.phase === 'ended',
    utterances,
    localUtterances: local.utterances.length,
    prefetchUsed,
    lines: lineMs.length,
    maxLineMs: Math.max(...lineMs),
    maxNightMs: Math.max(0, ...nightMs),
  });
  out.setAttribute('data-done', 'true');
}

void run().catch((e: unknown) => {
  const out = document.querySelector('#results')!;
  out.textContent = JSON.stringify({ error: e instanceof Error ? e.message : String(e) });
  out.setAttribute('data-done', 'true');
});
