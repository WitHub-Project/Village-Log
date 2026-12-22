/// <reference lib="webworker" />
import type { CpuLineSet, Difficulty } from '@domain/content';
import { createCpuBrain, type CpuBrain, type CpuProfile, type ViewOptions } from '@domain/cpu';
import { apply, awaiting, boardOf, type SoloCommand, type SoloState } from '@domain/gm/engine';
import type { ClaimableRole, PlayerId } from '@domain/types';
import { exposeWorkerApi } from './client';
import { createRng } from './rng';

/**
 * cpu Worker（WRK-03。設計 2.2・5.2、DEC-06、ADR 0009）。
 * GM の秘匿状態の正本は app/solo が持ち、呼ぶたびに状態（乱数の実装を除いたもの）を渡す。
 * Worker は同じエンジンの1手を CPU の判断つきで進めて、次の状態を返す。持つのは CPU の記憶と計算のキャッシュだけ。
 * 次の1発言を先読みし、あなたが発言するなど状態が変わったら捨てる。
 */
export type SoloStateData = Omit<SoloState, 'rng'>;

export interface CpuWorkerSetup {
  readonly profiles: Readonly<Record<PlayerId, CpuProfile>>;
  readonly sets: readonly CpuLineSet[];
  readonly view: ViewOptions;
  readonly difficulty?: Difficulty;
  /** 表示名（セリフの差し込み）。 */
  readonly names: Readonly<Record<PlayerId, string>>;
}

export interface CpuUtteranceOut {
  readonly speaker: PlayerId;
  /** 話しかけた相手（みんなに向けた発言ならなし）。 */
  readonly to?: PlayerId;
  readonly setId: string;
  readonly lineId: string;
  readonly text: string;
  readonly day: number;
  readonly round: number;
}

export interface CpuStepResult {
  readonly state: SoloStateData;
  /** この1手で CPU が話したセリフ。 */
  readonly utterances: readonly CpuUtteranceOut[];
  /** この1手にかかった時間（ミリ秒）。先読みが使えたときは先読みにかかった時間。 */
  readonly ms: number;
  /** 先読みを使ったか。 */
  readonly prefetched: boolean;
}

let brain: CpuBrain | undefined;
let pending: { key: string; result: CpuStepResult; restore: () => void } | undefined;

const withRng = (data: SoloStateData): SoloState => ({ ...data, rng: createRng });
const strip = ({ rng: _rng, ...data }: SoloState): SoloStateData => data;
/** 状態の同一性（先読みが使えるか）。事実の数・段階・ラウンド・発言の数・票・夜の行動で決まる。 */
const keyOf = (d: SoloStateData) =>
  [
    d.clock.day,
    d.clock.phase,
    d.round,
    d.spoken,
    d.log.length,
    d.ballots.length,
    d.pendingNight.length,
    d.at,
  ].join('|');

function need(): CpuBrain {
  if (!brain) throw new Error('cpu Worker が初期化されていない（init を先に呼ぶ）');
  return brain;
}

function run(data: SoloStateData, command: SoloCommand): CpuStepResult {
  const b = need();
  const t0 = performance.now();
  const before = b.utterances.length;
  const next = apply(withRng(data), command, b);
  return {
    state: strip(next),
    utterances: b.utterances.slice(before).map((u) => ({
      speaker: u.speaker,
      ...(u.to !== undefined ? { to: u.to } : {}),
      setId: u.line.setId,
      lineId: u.line.lineId,
      text: u.line.text,
      day: u.day,
      round: u.round,
    })),
    ms: performance.now() - t0,
    prefetched: false,
  };
}

function discard(): void {
  pending?.restore();
  pending = undefined;
}

export const cpuApi = {
  init(setup: CpuWorkerSetup): void {
    pending = undefined;
    brain = createCpuBrain({
      profiles: setup.profiles,
      sets: setup.sets,
      view: setup.view,
      ...(setup.difficulty ? { difficulty: setup.difficulty } : {}),
      nameOf: (p) => setup.names[p] ?? String(p),
    });
  },
  /** 1手進める（CPU の発言・投票・夜の行動を含む）。 */
  step(data: SoloStateData, command: SoloCommand): CpuStepResult {
    if (pending && command.type === 'nextLine' && pending.key === keyOf(data)) {
      const result = { ...pending.result, prefetched: true };
      pending = undefined;
      return result;
    }
    discard();
    return run(data, command);
  },
  /** 議論の途中なら、次の1発言を先に計算しておく。 */
  prefetch(data: SoloStateData): boolean {
    discard();
    if (awaiting(withRng(data)).kind !== 'talk') return false;
    const restore = need().checkpoint();
    const result = run(data, { type: 'nextLine' });
    pending = { key: keyOf(data), result, restore };
    return true;
  },
  /** 先読みを捨てる（あなたが話し始めたとき）。 */
  discard,
  /** 人狼の CPU の襲撃の希望（UI-06）。 */
  mateWishes(data: SoloStateData, candidates: readonly PlayerId[]): Readonly<Record<PlayerId, PlayerId>> {
    const state = withRng(data);
    return need().mateWishes({ state, board: boardOf(state), rng: createRng(state.seed) }, candidates);
  },
  fakePlan(data: SoloStateData): Readonly<Record<PlayerId, ClaimableRole | null>> {
    return need().fakePlan(withRng(data));
  },
};

export type CpuApi = typeof cpuApi;

exposeWorkerApi(cpuApi);
