import { signal, type ReadonlySignal } from '@preact/signals';
import type { SpeechSegment } from '@domain/ports/witcore';
import { retractedIds } from '@domain/board/log';
import type { Fact, FactEntry, FactId, GameId, Knowledge, PlayerId, Regulation } from '@domain/types';
import type { InferenceDelta, InferenceSummary } from '@workers/brain-core';
import type { BrainApi, InputResult } from '@workers/brain.worker';
import type { StopResult } from '@workers/speech.worker';
import { recordFacts, setFactStatus } from '@storage/games';
import type { UtteranceRecord, VillageLogDb } from '@storage/schema';
import { tagLabel } from '../log/log';

/**
 * app/real（REAL-05。設計 5.1、仕様 4・4.3・4.4）。押して話してから、ログと推理の表示まで。
 * 1 押下で録音を始め話者を仮置き → 2・3 指を離したら文字起こしを確定（音声は speech Worker の中で捨てる）
 * → 4 分類と抽出（brain）→ 5 事実（確信度0.9以上は確定、それ未満は確認待ち。認識の信頼度が低ければ確認待ち）
 * → 6 推理（まとめる）→ 7 表示と保存。話者が未定の発言は 4 で止め、席のタップで話者が決まったら 5 から回す。
 * 操作は1つずつ順に処理する（押す・離す・席のタップが重なっても順番どおり）。
 */
export const AUTO_CONFIRM = 0.9;
/** これ未満の認識は「聞き取れませんでした」（推理に使わない。仮の値。PLAN §5 GAP-25）。 */
export const MISHEAR_BELOW = 0.5;
/** 続けて聞き取れなかったら手入力を案内する回数（仮の値。GAP-25）。 */
export const MISHEAR_GUIDE_AFTER = 2;
export const UNDO_MS = 5000;

export interface SpeechPort {
  start(): Promise<void>;
  stop(): Promise<StopResult>;
}

export type BrainPort = Pick<
  { [K in keyof BrainApi]: (...a: Parameters<BrainApi[K]>) => Promise<Awaited<ReturnType<BrainApi[K]>>> },
  | 'input'
  | 'setStatus'
  | 'retract'
  | 'infer'
  | 'summary'
  | 'appendEntries'
  | 'nextSpeakers'
  | 'addFacts'
  | 'reassignUtterance'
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

/** 再開のときに保存から戻すもの。 */
export interface RealRestore {
  readonly utterances: readonly UtteranceRecord[];
  readonly log: readonly FactEntry[];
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

export type RealNotice =
  | { readonly kind: 'mishear'; readonly guide: boolean }
  | { readonly kind: 'speechFailed'; readonly error: string };

/** リアルの段階（議論・投票・夜。F-07）。 */
export type RealPhase = 'day' | 'vote' | 'night';
export const REAL_PHASE_LABELS: Readonly<Record<RealPhase, string>> = {
  day: '議論',
  vote: '投票',
  night: '夜',
};
const DEATHS = new Set(['execute', 'attack', 'suddenDeath']);

/** その日の票（同じ人の票は後のものが残る）。 */
export interface RealVote {
  readonly by: string;
  readonly target: string;
}

export interface RealView {
  readonly day: number;
  readonly phase: RealPhase;
  /** 死亡した人（処刑・襲撃・突然死）。 */
  readonly dead: readonly string[];
  /** きょう記録した票（UX-16）。 */
  readonly votes: readonly RealVote[];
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
  /** 「聞き取れませんでした」・音声が使えない。 */
  readonly notice?: RealNotice;
  readonly summary?: InferenceSummary;
  /** 前回の推理から変わったところ（通知に使う）。 */
  readonly changes?: InferenceDelta;
  readonly lastTimings?: Timings;
  /** 次の話者候補（最大2席）。 */
  readonly next: readonly string[];
}

interface Waiting {
  readonly utteranceId: string;
  readonly text: string;
  readonly heard: number;
  readonly day: number;
  readonly releasedAt: number;
}

/** 票を足す（同じ人は置き換える）。 */
function addVotes(votes: readonly RealVote[], entries: readonly FactEntry[], day: number): RealVote[] {
  const byVoter = new Map(votes.map((v) => [v.by, v]));
  for (const { fact } of entries)
    if (fact.kind === 'vote' && fact.day === day) byVoter.set(fact.by, { by: fact.by, target: fact.target });
  return [...byVoter.values()];
}

const SEQ = /:r(\d+)$/;

export class RealSession {
  readonly #view = signal<RealView>({
    day: 1,
    phase: 'day',
    dead: [],
    votes: [],
    recording: false,
    speaker: null,
    awaitingSpeaker: false,
    lines: [],
    pending: [],
    undoable: [],
    next: [],
  });
  #seq = 0;
  #mishears = 0;
  #waiting: Waiting | undefined;
  /** 取り消していない票（訂正で取り消す事実を探す。UX-19）。 */
  #votes: readonly FactEntry[] = [];
  /** 手入力の行と、その行の事実（訂正した票を行から外す。UX-19）。 */
  readonly #manualFacts = new Map<string, readonly FactEntry[]>();
  #queue: Promise<unknown> = Promise.resolve();
  readonly #names: Map<string, string>;

  constructor(
    private readonly deps: RealDeps,
    restore?: RealRestore,
  ) {
    this.#names = new Map(deps.players.map((p) => [p.id, p.name]));
    if (restore) this.#restore(restore);
  }

  get view(): ReadonlySignal<RealView> {
    return this.#view;
  }

  #set(patch: Partial<RealView>) {
    this.#view.value = { ...this.#view.value, ...patch };
  }
  #name = (p: PlayerId) => this.#names.get(p) ?? String(p);
  #label = (e: FactEntry): string => {
    const f = e.fact;
    const t = tagLabel(f, this.#name);
    if (t) return t;
    if (f.kind === 'execute') return `処刑: ${this.#name(f.target)}`;
    if (f.kind === 'attack') return `襲撃: ${this.#name(f.target)}`;
    if (f.kind === 'suddenDeath') return `突然死: ${this.#name(f.target)}`;
    if (f.kind === 'vote') return `投票: ${this.#name(f.target)}`;
    return f.kind;
  };

  /** 操作を1つずつ順に処理する。 */
  #act<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(fn, fn);
    this.#queue = run.catch(() => undefined);
    return run;
  }

  #restore({ utterances, log }: RealRestore) {
    const rows = utterances
      .filter((u) => u.gameId === this.deps.gameId)
      .slice()
      .sort((a, b) => a.at - b.at);
    this.#seq = rows.reduce((m, u) => Math.max(m, Number(SEQ.exec(u.id)?.[1] ?? -1) + 1), 0);
    const tags = new Map<string, string[]>();
    for (const e of log) {
      if (!e.sourceUtteranceId || e.fact.kind === 'talk' || e.status === 'rejected') continue;
      tags.set(e.sourceUtteranceId, [...(tags.get(e.sourceUtteranceId) ?? []), this.#label(e)]);
    }
    const gone0 = retractedIds(log);
    const manual = log.filter(
      (e) =>
        !e.sourceUtteranceId &&
        !gone0.has(e.id) &&
        e.status !== 'rejected' &&
        e.fact.kind !== 'talk' &&
        e.fact.kind !== 'phase' &&
        e.fact.kind !== 'retract',
    );
    const lines = [
      ...rows.map((u) => ({
        at: u.at,
        line: this.#line(u.id, u.day, u.speaker, u.text ?? '', tags.get(u.id) ?? []),
      })),
      ...manualGroups(manual).map((entries) => {
        const { at, fact } = entries[0]!;
        return { at, line: this.#manualLine(entries, 'day' in fact ? fact.day : 1) };
      }),
    ]
      .sort((a, b) => a.at - b.at)
      .map((x) => x.line);
    const last = rows.at(-1);
    const waitingRow = last && last.speakerStatus === 'unknown' ? last : undefined;
    if (waitingRow)
      this.#waiting = {
        utteranceId: waitingRow.id,
        text: waitingRow.text ?? '',
        heard: waitingRow.confidence ?? 1,
        day: waitingRow.day,
        releasedAt: 0,
      };
    const days = [...rows.map((u) => u.day), ...log.map((e) => ('day' in e.fact ? e.fact.day : 1))];
    const gone = retractedIds(log);
    const live = log.filter((e) => !gone.has(e.id) && e.status !== 'rejected');
    const lastPhase = [...live].reverse().find((e) => e.fact.kind === 'phase');
    const phase = lastPhase?.fact.kind === 'phase' ? toRealPhase(lastPhase.fact.phase) : 'day';
    const day = Math.max(1, ...days);
    this.#votes = live.filter((e) => e.fact.kind === 'vote');
    this.#set({
      day,
      votes: addVotes([], this.#votes, day),
      phase,
      dead: live.filter((e) => DEATHS.has(e.fact.kind)).map((e) => ('target' in e.fact ? e.fact.target : '')),
      lines,
      awaitingSpeaker: waitingRow !== undefined,
      pending: log
        .filter((e) => e.status === 'pending' && e.fact.kind !== 'talk')
        .map((e) => ({ factId: e.id, label: this.#pendingLabel(e) })),
    });
  }

  #pendingLabel(e: FactEntry): string {
    const by = 'by' in e.fact ? e.fact.by : 'from' in e.fact ? e.fact.from : undefined;
    return by ? `${this.#name(by)}: ${this.#label(e)}` : this.#label(e);
  }

  /** 手入力の1行。まとめて入れた票は「あや・けん: 投票: そう」と1つにする。 */
  #manualLine(entries: readonly FactEntry[], day: number): RealLogLine {
    const tags = [...new Set(entries.map(this.#label))];
    const voters = entries.flatMap((e) => (e.fact.kind === 'vote' ? [this.#name(e.fact.by)] : []));
    const text =
      tags.length === 1 && voters.length === entries.length
        ? `${voters.join('・')}: ${tags[0]!}`
        : entries.map((e) => this.#pendingLabel(e)).join('、');
    this.#manualFacts.set(entries[0]!.id, entries);
    return { id: entries[0]!.id, day, name: '手入力', text, tags };
  }

  setDay(day: number) {
    this.#set({ day });
  }

  /** 1: 押下。話者は仮置き（スワイプしなければ null）。音声が使えなければ手入力を案内する。 */
  press(speaker: string | null): Promise<boolean> {
    return this.#act(async () => {
      this.#set({ recording: true, speaker, awaitingSpeaker: false });
      try {
        await this.deps.speech.start();
        // 話者未定のまま次を押したら、前の発言は話者未定のまま残す
        this.#waiting = undefined;
        return true;
      } catch (e) {
        this.#set({
          recording: false,
          awaitingSpeaker: this.#waiting !== undefined,
          notice: { kind: 'speechFailed', error: e instanceof Error ? e.message : String(e) },
        });
        return false;
      }
    });
  }

  /** 録音中に話者を変える（スワイプの向き）。順番を待たずにすぐ反映する。 */
  setSpeaker(speaker: string | null) {
    if (this.#view.value.recording) this.#set({ speaker });
  }

  /** 2・3: 指を離す。話者が決まっていれば 4〜7 まで回す。 */
  release(): Promise<Timings | undefined> {
    const t1 = this.deps.clock();
    return this.#act(async () => {
      if (!this.#view.value.recording) return undefined;
      const speaker = this.#view.value.speaker;
      let r: StopResult;
      try {
        r = await this.deps.speech.stop();
      } catch (e) {
        // マイクや認識の失敗は、離したときに分かる
        this.#set({
          recording: false,
          awaitingSpeaker: false,
          notice: { kind: 'speechFailed', error: e instanceof Error ? e.message : String(e) },
        });
        return undefined;
      }
      const t2 = this.deps.clock();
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
      const waiting: Waiting = {
        utteranceId: id,
        text: final.text,
        heard: final.confidence,
        day,
        releasedAt: t1,
      };
      if (!speaker) {
        // 話者未定: 4 で止める（事実は作らない）
        await this.deps.brain.input({ text: final.text, day, heard: final.confidence }, this.deps.now(), id);
        this.#waiting = waiting;
        this.#set({
          awaitingSpeaker: true,
          lines: [...this.#view.value.lines, this.#line(id, day, undefined, final.text, [])],
        });
        return undefined;
      }
      return this.#run(waiting, speaker as PlayerId, t2 - t1, true);
    });
  }

  /** 話者未定の発言（または録音中）に、席のタップで話者を決める。 */
  assign(speaker: string): Promise<Timings | undefined> {
    if (this.#view.value.recording) {
      this.#set({ speaker });
      return Promise.resolve(undefined);
    }
    return this.#act(async () => {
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
    });
  }

  async #run(w: Waiting, speaker: PlayerId, speechMs: number, fromRelease: boolean): Promise<Timings> {
    const last = [...this.#view.value.lines].reverse().find((l) => l.speaker);
    const r: InputResult = await this.deps.brain.input(
      {
        text: w.text,
        speaker,
        day: w.day,
        heard: w.heard,
        ...(last?.speaker ? { lastSpeaker: last.speaker as PlayerId } : {}),
      },
      this.deps.now(),
      w.utteranceId,
    );
    await recordFacts(this.deps.db, this.deps.gameId, r.entries);
    const shown = r.entries.filter((e) => e.fact.kind !== 'talk');
    const auto = shown.filter((e) => e.status === 'confirmed');
    const pending = shown.filter((e) => e.status === 'pending');
    const t6 = this.deps.clock();
    const inferred = await this.deps.brain.infer();
    const summary = inferred ? await this.deps.brain.summary() : this.#view.value.summary;
    const next = await this.deps.brain.nextSpeakers(speaker, w.day);
    const t7 = this.deps.clock();
    const timings: Timings = {
      speech: speechMs,
      understand: r.ms.understand,
      record: r.ms.record,
      infer: inferred ? t7 - t6 : 0,
      total: fromRelease ? t7 - w.releasedAt : t7 - t6 + r.ms.understand + r.ms.record,
    };
    const tagged = (e: FactEntry) => ({ factId: e.id, label: `${this.#name(speaker)}: ${this.#label(e)}` });
    this.#set({
      lines: [
        ...this.#view.value.lines,
        this.#line(w.utteranceId, w.day, speaker, w.text, shown.map(this.#label)),
      ],
      pending: [...this.#view.value.pending, ...pending.map(tagged)],
      undoable: [...this.#view.value.undoable, ...auto.map(tagged)],
      ...(summary ? { summary } : {}),
      ...(inferred ? { changes: inferred.value } : {}),
      lastTimings: timings,
      next,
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

  /** 手入力（定型ボタン: CO・結果・投票・処刑・襲撃。F-06）。確定で足し、ログに1行出す。 */
  manual(facts: readonly Fact[]): Promise<void> {
    return this.#act(async () => {
      const entries = await this.deps.brain.addFacts(facts, this.deps.now());
      await recordFacts(this.deps.db, this.deps.gameId, entries);
      const deaths = entries
        .filter((e) => DEATHS.has(e.fact.kind))
        .map((e) => ('target' in e.fact ? e.fact.target : ''));
      const shown = entries.filter((e) => e.fact.kind !== 'phase');
      this.#votes = [...this.#votes, ...entries.filter((e) => e.fact.kind === 'vote')];
      this.#set({
        dead: [...new Set([...this.#view.value.dead, ...deaths])],
        votes: addVotes(this.#view.value.votes, entries, this.#view.value.day),
        ...(shown.length
          ? { lines: [...this.#view.value.lines, this.#manualLine(shown, this.#view.value.day)] }
          : {}),
      });
      await this.#refresh();
    });
  }

  /**
   * きょうの票の訂正（UX-19。ADR 0030）。その人の票を取り消し、投票先があれば入れ直す（なければ票を消すだけ）。
   * 入れ直して隠れていた前の票も一緒に取り消す。残すと、消したときに前の票が戻る。
   */
  correctVote(by: string, target?: string): Promise<void> {
    return this.#act(async () => {
      const day = this.#view.value.day;
      const old = this.#votes.filter(
        ({ fact }) => fact.kind === 'vote' && fact.day === day && fact.by === by,
      );
      const last = old.at(-1)?.fact;
      if (last?.kind !== 'vote' || last.target === target) return;
      const at = this.deps.now();
      const entries: FactEntry[] = [];
      for (const e of old) entries.push(await this.deps.brain.retract(e.id, at));
      const added = target
        ? await this.deps.brain.addFacts([{ ...last, target: target as PlayerId }], at)
        : [];
      await recordFacts(this.deps.db, this.deps.gameId, [...entries, ...added]);
      const gone = new Set(old.map((e) => e.id));
      this.#votes = [...this.#votes.filter((e) => !gone.has(e.id)), ...added];
      const lines = this.#view.value.lines.flatMap((l) => {
        const facts = this.#manualFacts.get(l.id);
        const rest = facts?.filter((e) => !gone.has(e.id));
        if (!facts || !rest || rest.length === facts.length) return [l];
        this.#manualFacts.delete(l.id);
        return rest.length ? [this.#manualLine(rest, l.day)] : [];
      });
      this.#set({
        votes: addVotes([], this.#votes, day),
        lines: added.length ? [...lines, this.#manualLine(added, day)] : lines,
      });
      await this.#refresh();
    });
  }

  /** 段階を進める（議論 → 投票 → 夜 → 次の日の議論。F-07）。 */
  advance(): Promise<void> {
    const { day, phase } = this.#view.value;
    const next: { day: number; phase: RealPhase } =
      phase === 'day'
        ? { day, phase: 'vote' }
        : phase === 'vote'
          ? { day, phase: 'night' }
          : { day: day + 1, phase: 'day' };
    this.#set(next.day === day ? next : { ...next, votes: [] });
    return this.manual([{ kind: 'phase', day: next.day, phase: next.phase }]);
  }

  /** 発言の話者を付け替える（直前の発言カードを席へドラッグ。取り消し＋新しい話者の事実。仕様 4.1）。 */
  reassign(utteranceId: string, speaker: string): Promise<void> {
    return this.#act(async () => {
      const line = this.#view.value.lines.find((l) => l.id === utteranceId);
      if (!line?.speaker || line.speaker === speaker) return;
      const entries = await this.deps.brain.reassignUtterance(
        utteranceId,
        speaker as PlayerId,
        this.deps.now(),
      );
      await recordFacts(this.deps.db, this.deps.gameId, entries);
      await this.deps.db.utterances.update(utteranceId, {
        speaker: speaker as PlayerId,
        speakerStatus: 'known',
      });
      const gone = new Set(
        entries.flatMap((e) => (e.fact.kind === 'retract' ? [e.fact.factId as string] : [])),
      );
      const added = entries.filter((e) => e.fact.kind !== 'retract' && e.fact.kind !== 'talk');
      const tagged = (e: FactEntry) => ({
        factId: e.id,
        label: `${this.#name(speaker as PlayerId)}: ${this.#label(e)}`,
      });
      this.#set({
        lines: this.#view.value.lines.map((l) =>
          l.id === utteranceId
            ? { ...l, speaker, name: this.#name(speaker as PlayerId), tags: added.map(this.#label) }
            : l,
        ),
        pending: [
          ...this.#view.value.pending.filter((p) => !gone.has(p.factId)),
          ...added.filter((e) => e.status === 'pending').map(tagged),
        ],
        undoable: this.#view.value.undoable.filter((u) => !gone.has(u.factId)),
      });
      await this.#refresh();
    });
  }

  /** 確認待ちを確定・却下する（仕様 4.3）。 */
  confirm(factId: string, yes: boolean): Promise<void> {
    return this.#act(async () => {
      const status = yes ? 'confirmed' : 'rejected';
      await this.deps.brain.setStatus(factId as FactId, status);
      await setFactStatus(this.deps.db, this.deps.gameId, factId as FactId, status);
      this.#set({ pending: this.#view.value.pending.filter((p) => p.factId !== factId) });
      await this.#refresh();
    });
  }

  /** 自動で確定したものを取り消す（5秒以内）。 */
  undo(factId: string): Promise<void> {
    return this.#act(async () => {
      if (!this.#view.value.undoable.some((u) => u.factId === factId)) return;
      const entry = await this.deps.brain.retract(factId as FactId, this.deps.now());
      await recordFacts(this.deps.db, this.deps.gameId, [entry]);
      this.#set({ undoable: this.#view.value.undoable.filter((u) => u.factId !== factId) });
      await this.#refresh();
    });
  }

  /** 手入力の事実（定型ボタン: CO・結果・投票・処刑・襲撃）。 */
  addFacts(entries: readonly FactEntry[]): Promise<void> {
    return this.#act(async () => {
      await this.deps.brain.appendEntries(entries);
      await recordFacts(this.deps.db, this.deps.gameId, entries);
      await this.#refresh();
    });
  }

  async #refresh() {
    const r = await this.deps.brain.infer();
    if (r) {
      const summary = await this.deps.brain.summary();
      this.#set({ ...(summary ? { summary } : {}), changes: r.value });
    }
  }
}

/** 再開のとき、まとめて入れた票（同じ時刻・同じ投票先）を1つの組に戻す。 */
function manualGroups(entries: readonly FactEntry[]): FactEntry[][] {
  const out: FactEntry[][] = [];
  for (const e of entries) {
    const last = out.at(-1);
    const f = last?.[0]?.fact;
    const same =
      f?.kind === 'vote' &&
      e.fact.kind === 'vote' &&
      last![0]!.at === e.at &&
      f.day === e.fact.day &&
      f.target === e.fact.target;
    if (same) last!.push(e);
    else out.push([e]);
  }
  return out;
}

function toRealPhase(p: string): RealPhase {
  return p === 'vote' || p === 'runoff' || p === 'execution'
    ? 'vote'
    : p === 'night' || p === 'night0'
      ? 'night'
      : 'day';
}
