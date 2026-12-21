import { signal, type ReadonlySignal } from '@preact/signals';
import type { SpeechSegment } from '@domain/ports/ai-core';
import type { FactEntry, FactId, GameId, Knowledge, PlayerId, Regulation } from '@domain/types';
import type { InferenceSummary } from '@workers/brain-core';
import type { BrainApi, InputResult } from '@workers/brain.worker';
import type { StopResult } from '@workers/speech.worker';
import { recordFacts, setFactStatus } from '@storage/games';
import type { VillageLogDb } from '@storage/schema';
import { tagLabel } from '../log/log';

/**
 * app/real（REAL-05。設計 5.1、仕様 4・4.3・4.4）。押して話してから、ログと推理の表示まで。
 * 1 押下で録音を始め話者を仮置き → 2・3 指を離したら文字起こしを確定（音声は speech Worker の中で捨てる）
 * → 4 分類と抽出（brain）→ 5 事実（確信度0.9以上は確定、それ未満は確認待ち）→ 6 推理（まとめる）→ 7 表示と保存。
 * 話者が未定の発言は 4 で止め、席をタップして話者が決まったら 5 から回す。各段の時間を測る。
 */
export const AUTO_CONFIRM = 0.9;
/** これ未満の認識は「聞き取れませんでした」（推理に使わない）。 */
export const MISHEAR_BELOW = 0.5;
/** 続けて聞き取れなかったら手入力を案内する回数。 */
export const MISHEAR_GUIDE_AFTER = 2;
export const UNDO_MS = 5000;

export interface SpeechPort {
  start(): Promise<void>;
  stop(): Promise<StopResult>;
}

export type BrainPort = Pick<
  { [K in keyof BrainApi]: (...a: Parameters<BrainApi[K]>) => Promise<Awaited<ReturnType<BrainApi[K]>>> },
  'input' | 'setStatus' | 'retract' | 'infer' | 'summary' | 'appendEntries'
>;

export interface RealDeps {
  readonly db: VillageLogDb;
  readonly gameId: GameId;
  readonly players: readonly { readonly id: PlayerId; readonly name: string }[];
  readonly regulation: Regulation;
  readonly knowledge: Knowledge;
  readonly speech: SpeechPort;
  readonly brain: BrainPort;
  /** 時刻（エポックミリ秒）。 */
  readonly now: () => number;
  /** 計測用の時刻（ミリ秒。performance.now）。 */
  readonly clock: () => number;
  /** 取り消しの期限切れを待つ（テストで差し替える）。 */
  readonly setTimer?: (fn: () => void, ms: number) => void;
}

export interface Timings {
  /** 3: 指を離してから文字起こしが確定するまで。 */
  readonly speech: number;
  readonly understand: number;
  readonly record: number;
  /** 6: 推理（まとめられたら 0）。 */
  readonly infer: number;
  /** 指を離してから表示まで。 */
  readonly total: number;
}

export interface RealLogLine {
  readonly id: string;
  readonly day: number;
  readonly speaker?: string;
  readonly name: string;
  readonly text: string;
  readonly tags: readonly string[];
}

export interface RealView {
  readonly day: number;
  readonly recording: boolean;
  /** 録音中か直前の発言の話者（未定は null）。 */
  readonly speaker: string | null;
  /** 直前の発言の話者が未定で、席のタップを待っている。 */
  readonly awaitingSpeaker: boolean;
  readonly lines: readonly RealLogLine[];
  /** 確認待ち（1タップで確定）。 */
  readonly pending: readonly { readonly factId: string; readonly label: string }[];
  /** 自動で確定し、取り消せるもの（5秒）。 */
  readonly undoable: readonly { readonly factId: string; readonly label: string }[];
  /** 「聞き取れませんでした」など。 */
  readonly notice?: { readonly kind: 'mishear'; readonly guide: boolean };
  readonly summary?: InferenceSummary;
  readonly lastTimings?: Timings;
}

interface Waiting {
  readonly utteranceId: string;
  readonly text: string;
  readonly day: number;
  readonly releasedAt: number;
}

export class RealSession {
  readonly #view = signal<RealView>({
    day: 1,
    recording: false,
    speaker: null,
    awaitingSpeaker: false,
    lines: [],
    pending: [],
    undoable: [],
  });
  #seq = 0;
  #mishears = 0;
  #waiting: Waiting | undefined;
  readonly #names: Map<string, string>;

  constructor(private readonly deps: RealDeps) {
    this.#names = new Map(deps.players.map((p) => [p.id, p.name]));
  }

  get view(): ReadonlySignal<RealView> {
    return this.#view;
  }

  #set(patch: Partial<RealView>) {
    this.#view.value = { ...this.#view.value, ...patch };
  }
  #name = (p: PlayerId) => this.#names.get(p) ?? String(p);

  setDay(day: number) {
    this.#set({ day });
  }

  /** 1: 押下。話者は仮置き（スワイプしなければ null）。 */
  async press(speaker: string | null): Promise<void> {
    this.#waiting = undefined;
    this.#set({ recording: true, speaker, awaitingSpeaker: false });
    await this.deps.speech.start();
  }

  /** 録音中に話者を変える（スワイプの向き）。 */
  setSpeaker(speaker: string | null) {
    this.#set({ speaker });
  }

  /** 2・3: 指を離す。話者が決まっていれば 4〜7 まで回す。 */
  async release(): Promise<Timings | undefined> {
    const t1 = this.deps.clock();
    const r = await this.deps.speech.stop();
    const t2 = this.deps.clock();
    const speaker = this.#view.value.speaker;
    this.#set({ recording: false });
    const final: SpeechSegment | null = r.final;
    if (!final || final.confidence < MISHEAR_BELOW || !final.text.trim()) {
      this.#mishears++;
      this.#set({
        notice: { kind: 'mishear', guide: this.#mishears >= MISHEAR_GUIDE_AFTER },
        awaitingSpeaker: false,
      });
      return undefined;
    }
    this.#mishears = 0;
    const id = `${this.deps.gameId}:r${this.#seq++}`;
    const day = this.#view.value.day;
    const { notice: _n, ...rest } = this.#view.value;
    this.#view.value = rest;
    await this.deps.db.utterances.put({
      id,
      gameId: this.deps.gameId,
      day,
      at: this.deps.now(),
      ...(speaker ? { speaker: speaker as PlayerId } : {}),
      speakerStatus: speaker ? 'known' : 'unknown',
      text: final.text,
      confidence: final.confidence,
    });
    const waiting: Waiting = { utteranceId: id, text: final.text, day, releasedAt: t1 };
    if (!speaker) {
      // 話者未定: 4 で止める（事実は作らない）
      await this.deps.brain.input({ text: final.text, day }, this.deps.now(), id);
      this.#waiting = waiting;
      this.#set({
        awaitingSpeaker: true,
        lines: [...this.#view.value.lines, this.#line(id, day, undefined, final.text, [])],
      });
      return undefined;
    }
    return this.#run(waiting, speaker as PlayerId, t2 - t1, true);
  }

  /** 話者未定の発言（または録音中）に、席のタップで話者を決める。 */
  async assign(speaker: string): Promise<Timings | undefined> {
    if (this.#view.value.recording) {
      this.#set({ speaker });
      return undefined;
    }
    const w = this.#waiting;
    if (!w) return undefined;
    this.#waiting = undefined;
    await this.deps.db.utterances.update(w.utteranceId, {
      speaker: speaker as PlayerId,
      speakerStatus: 'known',
    });
    this.#set({
      awaitingSpeaker: false,
      speaker,
      lines: this.#view.value.lines.filter((l) => l.id !== w.utteranceId),
    });
    return this.#run(w, speaker as PlayerId, 0, false);
  }

  async #run(w: Waiting, speaker: PlayerId, speechMs: number, fromRelease: boolean): Promise<Timings> {
    const last = [...this.#view.value.lines].reverse().find((l) => l.speaker);
    const r: InputResult = await this.deps.brain.input(
      {
        text: w.text,
        speaker,
        day: w.day,
        ...(last?.speaker ? { lastSpeaker: last.speaker as PlayerId } : {}),
      },
      this.deps.now(),
      w.utteranceId,
    );
    await recordFacts(this.deps.db, this.deps.gameId, r.entries);
    const shown = r.entries.filter((e) => e.fact.kind !== 'talk');
    const labelOf = (e: FactEntry) => tagLabel(e.fact, this.#name) ?? e.fact.kind;
    const auto = shown.filter((e) => e.status === 'confirmed');
    const pending = shown.filter((e) => e.status === 'pending');
    const t6 = this.deps.clock();
    const inferred = await this.deps.brain.infer();
    const summary = inferred ? await this.deps.brain.summary() : this.#view.value.summary;
    const t7 = this.deps.clock();
    const timings: Timings = {
      speech: speechMs,
      understand: r.ms.understand,
      record: r.ms.record,
      infer: inferred ? t7 - t6 : 0,
      total: fromRelease ? t7 - w.releasedAt : t7 - t6 + r.ms.understand + r.ms.record,
    };
    this.#set({
      lines: [
        ...this.#view.value.lines,
        this.#line(w.utteranceId, w.day, speaker, w.text, shown.map(labelOf)),
      ],
      pending: [
        ...this.#view.value.pending,
        ...pending.map((e) => ({ factId: e.id, label: `${this.#name(speaker)}: ${labelOf(e)}` })),
      ],
      undoable: [
        ...this.#view.value.undoable,
        ...auto.map((e) => ({ factId: e.id, label: `${this.#name(speaker)}: ${labelOf(e)}` })),
      ],
      ...(summary ? { summary } : {}),
      lastTimings: timings,
    });
    // 自動で確定したものは5秒だけ取り消せる
    const ids = new Set(auto.map((e) => e.id as string));
    if (ids.size)
      (this.deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms)))(() => {
        this.#set({ undoable: this.#view.value.undoable.filter((u) => !ids.has(u.factId)) });
      }, UNDO_MS);
    return timings;
  }

  #line(id: string, day: number, speaker: PlayerId | undefined, text: string, tags: string[]): RealLogLine {
    return {
      id,
      day,
      ...(speaker ? { speaker } : {}),
      name: speaker ? this.#name(speaker) : '話者未定',
      text,
      tags,
    };
  }

  /** 確認待ちを確定・却下する（仕様 4.3）。 */
  async confirm(factId: string, yes: boolean): Promise<void> {
    const status = yes ? 'confirmed' : 'rejected';
    await this.deps.brain.setStatus(factId as FactId, status);
    await setFactStatus(this.deps.db, this.deps.gameId, factId as FactId, status);
    this.#set({ pending: this.#view.value.pending.filter((p) => p.factId !== factId) });
    await this.#refresh();
  }

  /** 自動で確定したものを取り消す（5秒以内）。 */
  async undo(factId: string): Promise<void> {
    if (!this.#view.value.undoable.some((u) => u.factId === factId)) return;
    const entry = await this.deps.brain.retract(factId as FactId, this.deps.now());
    await recordFacts(this.deps.db, this.deps.gameId, [entry]);
    this.#set({ undoable: this.#view.value.undoable.filter((u) => u.factId !== factId) });
    await this.#refresh();
  }

  /** 手入力の事実（定型ボタン: CO・結果・投票・処刑・襲撃）。 */
  async addFacts(entries: readonly FactEntry[]): Promise<void> {
    await this.deps.brain.appendEntries(entries);
    await recordFacts(this.deps.db, this.deps.gameId, entries);
    await this.#refresh();
  }

  async #refresh() {
    const r = await this.deps.brain.infer();
    if (r) {
      const summary = await this.deps.brain.summary();
      if (summary) this.#set({ summary });
    }
  }
}
