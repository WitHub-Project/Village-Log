/**
 * 再現性テストの道具（GM-04。設計 12.1・仕様 10）。記録した入力とシードと各版から、
 * 事実の列・CPU のセリフ・推理の結果が完全に一致することを確かめる。
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { apply, awaiting, boardOf, ENGINE_VERSION, type SoloCommand } from '../../src/domain/gm/engine';
import { adviceStages, selectAdvices } from '../../src/domain/advice';
import type { AdvicesContent } from '../../src/domain/content';
import { detectContradictions } from '../../src/domain/inference/contradictions';
import { weighInference } from '../../src/domain/inference/weights';
import { referenceRank } from '../../src/domain/ports/fakes';
import { regulationOf } from '../../src/domain/test-support/builders';
import {
  SPEC_CONTRADICTIONS,
  SPEC_FEATURE_MULTIPLIERS,
  SPEC_HIDDEN_ROLE_WEIGHTS,
} from '../../src/domain/test-support/rules';
import { playSolo, soloGame } from '../../src/domain/test-support/solo';
import type { Regulation, Role } from '../../src/domain/types';

export const REPLAY_DIR = resolve(import.meta.dirname);
const ROOT = resolve(import.meta.dirname, '../..');

export interface ReplayVersions {
  readonly engine: number;
  /** 配信データ（CPU のセリフ）の sha256 の先頭16文字。 */
  readonly cpuLines: string;
  /** 配信データ（アドバイス）の sha256 の先頭16文字（ADV-07）。 */
  readonly advices: string;
  /** 埋め込み（ai-core。いまはフェイク）の版。 */
  readonly aiCore: string;
}

export interface ReplaySetup {
  readonly roles: Partial<Record<Role, number>>;
  readonly regulation: Partial<Regulation>;
  readonly seed: number;
  readonly rounds: number;
  readonly yourRole?: Role;
}

export interface ReplayFile {
  readonly name: string;
  readonly versions: ReplayVersions;
  readonly setup: ReplaySetup;
  readonly commands: readonly SoloCommand[];
  readonly expected: ReplayOutcome;
}

export interface ReplayOutcome {
  readonly winner: string;
  readonly days: number;
  readonly facts: readonly string[];
  readonly lines: readonly string[];
  /** 最後の盤面での、あなたから見た人狼度（小数6桁）。 */
  readonly inference: Readonly<Record<string, number>>;
  /** 最後の日の議論で、あなたに出すアドバイス（初心者・中級者。ADV-07）。 */
  readonly advice: readonly string[];
}

export function currentVersions(): ReplayVersions {
  const hash = (path: string) =>
    createHash('sha256')
      .update(readFileSync(resolve(ROOT, path)))
      .digest('hex')
      .slice(0, 16);
  return {
    engine: ENGINE_VERSION,
    cpuLines: hash('content/cpu-lines.v2.json'),
    advices: hash('content/advices.v1.json'),
    // 推理とセリフは埋め込みを使わない（ADR 0006）。ai-core の本物をつないだら、その版を入れる
    aiCore: 'fake-ngram-1',
  };
}

function regulationOfSetup(setup: ReplaySetup): Regulation {
  return regulationOf(setup.roles, setup.regulation);
}

function outcome(
  setup: ReplaySetup,
  run: ReturnType<typeof soloGame>,
  end: ReturnType<typeof playSolo>['state'],
): ReplayOutcome {
  const board = boardOf(end);
  const regulation = regulationOfSetup(setup);
  const you = end.you;
  const w = weighInference(board, end.secrets.knowledge[you]!, regulation, {
    features: SPEC_FEATURE_MULTIPLIERS,
    hiddenRoleWeights: SPEC_HIDDEN_ROLE_WEIGHTS,
  });
  const knowledge = end.secrets.knowledge[you]!;
  const clock = { day: end.clock.day, phase: 'day' as const };
  const input = {
    clock,
    board,
    regulation,
    you,
    role: knowledge.role!,
    knowledge,
    inference: w,
    findings: detectContradictions({
      board,
      regulation,
      config: SPEC_CONTRADICTIONS,
      knowledge,
      inference: w.base,
    }),
    stages: adviceStages({ clock, board, regulation }),
  };
  const advices = JSON.parse(
    readFileSync(resolve(ROOT, 'content/advices.v1.json'), 'utf8'),
  ) as AdvicesContent;
  const advice = (['beginner', 'intermediate'] as const).flatMap((level) =>
    selectAdvices(advices, {
      input,
      nameOf: (p) => String(p),
      level,
      now: 0,
      rank: referenceRank,
      seed: setup.seed,
    }).map((a) => `${level} ${a.advice.id} ${a.type} ${a.text} [${a.reasons.join('/')}]`),
  );
  return {
    advice,
    winner: end.winner!,
    days: end.clock.day,
    facts: end.log.map((e) => `${e.status}:${JSON.stringify(e.fact)}`),
    lines: run.brain.utterances.map(
      (u) => `d${u.day}r${u.round} ${String(u.speaker)} ${u.line.setId} ${u.line.text}`,
    ),
    inference: Object.fromEntries(
      end.players.map((p) => [p, Math.round((w.players[p]?.wolf ?? 0) * 1e6) / 1e6]),
    ),
  };
}

/** 決まった動きで1ゲーム遊び、正解ファイルの中身を作る。 */
export function record(name: string, setup: ReplaySetup): ReplayFile {
  const run = soloGame({
    regulation: regulationOfSetup(setup),
    seed: setup.seed,
    rounds: setup.rounds,
    ...(setup.yourRole ? { yourRole: setup.yourRole } : {}),
  });
  const { state, commands } = playSolo(run.state, run.brain);
  return { name, versions: currentVersions(), setup, commands, expected: outcome(setup, run, state) };
}

/** 記録した入力だけで遊び直す（自動の段階は進め、入力は記録の順に使う）。 */
export function replay(file: ReplayFile): ReplayOutcome {
  const run = soloGame({
    regulation: regulationOfSetup(file.setup),
    seed: file.setup.seed,
    rounds: file.setup.rounds,
    ...(file.setup.yourRole ? { yourRole: file.setup.yourRole } : {}),
  });
  let s = run.state;
  let i = 0;
  for (let guard = 0; guard < 5000 && s.clock.phase !== 'ended'; guard++) {
    if (awaiting(s).kind !== 'auto') {
      const c = file.commands[i++];
      if (!c) throw new Error('記録した入力が足りない');
      s = apply(s, c, run.brain);
    } else s = apply(s, { type: 'advance' }, run.brain);
  }
  if (i !== file.commands.length) throw new Error(`記録した入力が余った（${file.commands.length - i}件）`);
  return outcome(file.setup, run, s);
}

export const SCENARIOS: readonly { file: string; name: string; setup: ReplaySetup }[] = [
  {
    file: 'nine-villager.json',
    name: '9人村（初日占いは白通知）・あなたは村人',
    setup: {
      roles: { werewolf: 2, seer: 1, medium: 1, knight: 1, madman: 1, villager: 3 },
      regulation: { firstNightSeer: 'random-white' },
      seed: 7,
      rounds: 3,
      yourRole: 'villager',
    },
  },
  {
    file: 'five-seer.json',
    name: '5人村（初日占いあり・初日襲撃あり）・あなたは占い師',
    setup: {
      roles: { werewolf: 1, seer: 1, madman: 1, villager: 2 },
      regulation: { firstNightSeer: 'free', firstNightAttack: true },
      seed: 11,
      rounds: 3,
      yourRole: 'seer',
    },
  },
  {
    file: 'thirteen-wolf.json',
    name: '13人村・あなたは人狼',
    setup: {
      roles: { werewolf: 3, seer: 1, medium: 1, knight: 1, madman: 1, villager: 6 },
      regulation: { firstNightSeer: 'random-white', runoffTie: 'random' },
      seed: 23,
      rounds: 4,
      yourRole: 'werewolf',
    },
  },
];
