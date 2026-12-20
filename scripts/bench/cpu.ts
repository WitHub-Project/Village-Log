/**
 * CPU のベンチマーク。9人村の8体分の見立て（CPU-01。予算200ms）と、1ラウンドの組み立て（CPU-13。予算500ms）。
 *
 *   pnpm bench:cpu
 */
import { Bench } from 'tinybench';
import { createRng } from '../../src/app/shared/rng';
import { runRound } from '../../src/domain/cpu/round';
import { cpuViews } from '../../src/domain/cpu/view';
import { roundInput } from '../../src/domain/test-support/round';
import { deal, firstNightReveal } from '../../src/domain/gm/deal';
import { boardOf, firstPlayers, regulationOf } from '../../src/domain/test-support/builders';
import { SPEC_FEATURE_MULTIPLIERS } from '../../src/domain/test-support/rules';
import type { Fact, PlayerId } from '../../src/domain/types';

const BUDGET_MS = 200;
const ROUND_BUDGET_MS = 500;
const nine = regulationOf(
  { werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 },
  { firstNightSeer: 'random-white' },
);
const players = firstPlayers(9);
const secrets = firstNightReveal(
  deal({ players, regulation: nine, seed: 7, rng: createRng }),
  nine,
  7,
  createRng,
);
const of = (role: string) => players.filter((p) => secrets.roles[p] === role);
const [seer] = of('seer') as [PlayerId];
const [wolf] = of('werewolf') as [PlayerId];
const [madman] = of('madman') as [PlayerId];
const [medium] = of('medium') as [PlayerId];
const others = players.filter((p) => ![seer, wolf, madman, medium].includes(p));
const facts: Fact[] = [
  { kind: 'co', day: 1, by: seer, role: 'seer' },
  { kind: 'co', day: 1, by: madman, role: 'seer' },
  { kind: 'divine', day: 1, by: seer, target: others[0]!, result: 'white' },
  { kind: 'divine', day: 1, by: madman, target: others[1]!, result: 'black' },
  ...others.flatMap((p, i): Fact[] => [
    { kind: 'talk', day: 1, by: p, mentions: [players[(i + 2) % 9]!] },
    { kind: 'relation', day: 1, from: p, to: players[(i + 3) % 9]!, type: i % 2 ? 'suspect' : 'agree' },
    { kind: 'vote', day: 1, by: p, target: others[1]!, runoff: false },
  ]),
  { kind: 'execute', day: 1, target: others[1]! },
  { kind: 'attack', day: 2, target: others[2]! },
  { kind: 'co', day: 2, by: medium, role: 'medium' },
  { kind: 'medium', day: 2, by: medium, target: others[1]!, result: 'white' },
];
const board = boardOf(players, facts);
const cpus = players.slice(1);

const bench = new Bench({ time: 500, warmupTime: 100 });
bench.add('9人村 8体の見立て', () => {
  cpuViews(board, nine, secrets.knowledge, cpus, { features: SPEC_FEATURE_MULTIPLIERS });
});
const round = roundInput(
  facts.map((f) => f),
  { round: 2 },
);
bench.add('9人村 1ラウンド', () => {
  runRound(round);
});
await bench.run();
const budgets = [BUDGET_MS, ROUND_BUDGET_MS];
let over = false;
for (const [i, task] of bench.tasks.entries()) {
  const r = task.result;
  if (r.state !== 'completed') throw new Error(r.state);
  console.info(
    `${task.name}: 平均 ${r.latency.mean.toFixed(2)}ms・p99 ${r.latency.p99.toFixed(2)}ms（予算 ${budgets[i]}ms）`,
  );
  if (r.latency.mean > budgets[i]!) over = true;
}
if (over) {
  console.error('予算を超えた');
  process.exit(1);
}
