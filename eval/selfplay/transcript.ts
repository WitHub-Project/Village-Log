/**
 * 自動対戦の1ゲームを、読める形で書き出す（CPU-17）。会話が自然かどうかは、数字のほかに必ず目で読んで確かめる。
 *
 *   pnpm selfplay:read --preset 9 --difficulty hard --seed 90001
 *
 * シードとラウンド数が同じなら、自動対戦（cli.ts）の対戦と同じものになる。
 */
import { resolve } from 'node:path';
import type { Difficulty } from '../../src/domain/content';
import { ROLE_LABELS, type Fact } from '../../src/domain/types';
import { SELFPLAY_PRESETS } from './presets';
import { DEFAULT_ROUNDS, playGame, type Step } from './selfplay';

const DEATHS: Readonly<Partial<Record<Fact['kind'], string>>> = {
  execute: '処刑',
  attack: '襲撃',
  suddenDeath: '突然死',
};

function factLine(f: Fact): string | undefined {
  if (f.kind === 'vote') return `  投票${f.runoff ? '（決選）' : ''}: ${f.by} → ${f.target}`;
  const death = DEATHS[f.kind];
  return death && 'target' in f ? `  ■ ${f.day}日目の${death}: ${f.target}` : undefined;
}

export function transcript(preset: number, difficulty: Difficulty, seed: number, rounds = DEFAULT_ROUNDS) {
  const regulation = SELFPLAY_PRESETS[preset];
  if (!regulation) throw new Error(`プリセットがない: ${preset}人村`);
  const lines: string[] = [];
  let last: Step | undefined;
  let heading = '';
  const result = playGame(regulation, difficulty, seed, rounds, undefined, (step) => {
    const { roles } = step.state.secrets;
    if (!last)
      lines.push(
        `${regulation.name}・${difficulty}・シード ${seed}`,
        ...step.state.players.map((p) => `  ${p}: ${ROLE_LABELS[roles[p]!]}（${step.personalities[p]}）`),
      );
    last = step;
    for (const u of step.spoken) {
      const talk = u.facts.find((f) => f.kind === 'talk');
      const now = `【${talk && 'day' in talk ? talk.day : step.state.clock.day}日目】`;
      if (now !== heading) lines.push((heading = now));
      lines.push(
        `  ${u.speaker}(${ROLE_LABELS[roles[u.speaker]!]}): ${u.line.text}  <${u.intent.category} ${u.line.setId}>`,
      );
    }
    for (const f of step.facts) {
      const line = factLine(f);
      if (line) lines.push(line);
    }
  });
  for (const a of last?.state.secrets.nightActions ?? [])
    lines.push(`  夜の行動 ${a.day}日目 ${a.kind}: ${a.actor} → ${a.target}`);
  lines.push(
    result.breakdown
      ? `破綻: ${result.breakdown.message}`
      : `${result.days}日目に${result.winner === 'village' ? '村人' : '人狼'}陣営の勝ち`,
    ...(result.falseLines ?? []).map((l) => `場面と食い違う発言: ${l}`),
  );
  return lines;
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const value = (name: string, fallback: string) => {
    const i = process.argv.indexOf(name);
    return (i >= 0 ? process.argv[i + 1] : undefined) ?? fallback;
  };
  console.info(
    transcript(
      Number(value('--preset', '9')),
      value('--difficulty', 'normal') as Difficulty,
      Number(value('--seed', '1')),
      Number(value('--rounds', String(DEFAULT_ROUNDS))),
    ).join('\n'),
  );
}
