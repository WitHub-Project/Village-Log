/**
 * 振り返りの画面テスト（tests/e2e/review.spec.ts）が使う、終わったソロのゲーム（UI-09）。
 * domain の決まった進行（test-support の playSolo）で9人村を最後まで進め、保存の形にして書く。
 *
 *   pnpm exec tsx scripts/e2e/review-fixture.ts
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import regulations from '../../content/regulations.v1.json';
import type { RegulationsContent } from '../../src/domain/content/types';
import { playSolo, soloGame } from '../../src/domain/test-support/solo';

const root = resolve(import.meta.dirname, '../..');
const reg = (regulations as unknown as RegulationsContent).presets.find((p) => p.id === 'v9')!;
const { state: start, brain, players } = soloGame({ regulation: reg, seed: 7 });
const { state } = playSolo(start, brain);
const NAMES = ['あなた', 'タク', 'レン', 'ミオ', 'アリス', 'ケイ', 'ハル', 'チカ', 'ガク'];
const gameId = 'review-fixture';
const at0 = Date.UTC(2026, 11, 20, 3);

const dayOf = (f: { fact: object }) => ('day' in f.fact ? (f.fact as { day: number }).day : 0);
const out = {
  game: {
    id: gameId,
    pillar: 'solo',
    mode: 'battle',
    regulation: {
      id: reg.id,
      name: reg.name,
      roles: reg.roles,
      firstNightSeer: reg.firstNightSeer,
      firstNightAttack: reg.firstNightAttack,
      consecutiveGuard: reg.consecutiveGuard,
      runoffTie: reg.runoffTie,
      villagersNeverLie: reg.villagersNeverLie,
    },
    you: state.you,
    difficulty: 'easy',
    startedAt: at0,
    endedAt: at0 + 30 * 60_000,
    status: 'ended',
    winner: state.winner,
  },
  players: players.map((id, seat) => ({
    gameId,
    id,
    name: NAMES[seat]!,
    seat,
    role: state.secrets.roles[id],
  })),
  facts: state.log.map((e) => ({ ...e, gameId, day: dayOf(e) })),
  secrets: [{ gameId, kind: 'knowledge', plain: state.secrets.knowledge, schemaVersion: 1 }],
  yourRole: state.secrets.roles[state.you],
};
writeFileSync(resolve(root, 'tests/e2e/data/review-game.json'), JSON.stringify(out, null, 1) + '\n');
console.info(`勝ち: ${state.winner}・あなた: ${out.yourRole}・事実 ${out.facts.length} 件`);
