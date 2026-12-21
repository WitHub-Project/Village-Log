/// <reference lib="webworker" />
import type { FactLog } from '@domain/board/log';
import type { Fact, FactEntry, FactId, Knowledge, PlayerId } from '@domain/types';
import type { Understanding } from '@domain/utterance/understand';
import {
  BrainCore,
  coalesce,
  type BrainSetup,
  type InferenceDelta,
  type InferenceSummary,
  type Timed,
  type UnderstandRequest,
} from './brain-core';
import { exposeWorkerApi } from './client';

/**
 * brain Worker（WRK-02。設計 2.2・5.1）。発言の分類と抽出（4）、事実の追加（5）、推理（6）。
 * 推理は短い間に続いた依頼を最後の1回にまとめ、前回から変わったところだけを返す。
 */
export const INFER_COALESCE_MS = 30;

let core: BrainCore | undefined;
let inferLatest: (() => Promise<Timed<InferenceDelta> | undefined>) | undefined;

function need(): BrainCore {
  if (!core) throw new Error('brain Worker が初期化されていない（init を先に呼ぶ）');
  return core;
}

export interface InputResult {
  readonly understanding: Understanding;
  readonly entries: readonly FactEntry[];
  /** 設計 5.1 の 4・5 の時間（ミリ秒）。 */
  readonly ms: { readonly understand: number; readonly record: number };
}

export const brainApi = {
  init(setup: BrainSetup): void {
    const c = new BrainCore(setup);
    core = c;
    inferLatest = coalesce(() => c.infer(), INFER_COALESCE_MS);
  },
  /** 4 だけ（分類と抽出。事実は足さない。app/solo の自由入力）。 */
  understand(req: UnderstandRequest): Promise<Timed<Understanding>> {
    return need().understand(req);
  },
  /** 4 と 5（話者が未定なら 4 だけ）。 */
  async input(req: UnderstandRequest, at: number, sourceUtteranceId?: string): Promise<InputResult> {
    const c = need();
    const u = await c.understand(req);
    if (req.speaker === undefined)
      return { understanding: u.value, entries: [], ms: { understand: u.ms, record: 0 } };
    const r = c.record(u.value, at, sourceUtteranceId);
    return { understanding: u.value, entries: r.value, ms: { understand: u.ms, record: r.ms } };
  },
  setKnowledge(k: Knowledge): void {
    need().setKnowledge(k);
  },
  addFacts(facts: readonly Fact[], at: number): FactEntry[] {
    return need().addFacts(facts, at);
  },
  reassignUtterance(sourceUtteranceId: string, speaker: PlayerId, at: number): FactEntry[] {
    return need().reassignUtterance(sourceUtteranceId, speaker, at);
  },
  appendEntries(entries: readonly FactEntry[]): void {
    need().appendEntries(entries);
  },
  setStatus(id: FactId, status: 'confirmed' | 'rejected'): void {
    need().setStatus(id, status);
  },
  retract(id: FactId, at: number): FactEntry {
    return need().retract(id, at);
  },
  /** 6（まとめる）。まとめられて捨てた依頼は undefined。 */
  infer(): Promise<Timed<InferenceDelta> | undefined> {
    need();
    return inferLatest!();
  },
  /** 6（すぐに）。 */
  inferNow(): Timed<InferenceDelta> {
    return need().infer();
  },
  nextSpeakers(lastSpeaker: PlayerId | undefined, day?: number): PlayerId[] {
    return need().nextSpeakers(lastSpeaker, day);
  },
  /** 最後に推理した結果の全体（APP-04 のスナップショット）。 */
  summary(): InferenceSummary | undefined {
    return need().summary;
  },
  log(): FactLog {
    return need().factLog;
  },
};

export type BrainApi = typeof brainApi;

exposeWorkerApi(brainApi);
