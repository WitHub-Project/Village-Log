import { advanceBoard, buildBoard, claimedRole, type Board } from '@domain/board/board';
import { nextSpeakers } from '@domain/seating/seating';
import { append, confirm, reassignUtterance, reject, retract, type FactLog } from '@domain/board/log';
import type { DictionaryEntry } from '@domain/content';
import {
  detectContradictions,
  type ContradictionConfig,
  type Finding,
} from '@domain/inference/contradictions';
import { DEFAULT_LINE_WEIGHTS, topLines, type Line, type LineWeights } from '@domain/inference/lines';
import { weighInference, type WeightOptions } from '@domain/inference/weights';
import type { Fact, FactEntry, FactId, Knowledge, PlayerId, Regulation } from '@domain/types';
import { ruleClassifier } from '@domain/utterance/classify';
import { compileDictionary, type Dictionary, type NameEntry } from '@domain/utterance/normalize';
import {
  recordUnderstanding,
  understandUtterance,
  type FactCandidate,
  type Understanding,
  AUTO_CONFIRM_CONFIDENCE,
} from '@domain/utterance/understand';

/**
 * brain Worker の中身（WRK-02。設計 2.2・5.1）。Worker の外でもテストできるように分けておく。
 * 5.1 の 4（抽出と分類）・5（事実にする）・6（盤面と推理）を受け持ち、6 は前回から変わったところだけを返す。
 */
export interface BrainSetup {
  readonly players: readonly PlayerId[];
  readonly regulation: Regulation;
  /** あなたの知識（ソロは自分の役職と結果。リアル支援は記録係の視点）。 */
  readonly knowledge: Knowledge;
  readonly names: readonly NameEntry[];
  readonly dictionary?: readonly DictionaryEntry[];
  readonly weights: Pick<WeightOptions, 'features' | 'hiddenRoleWeights' | 'displayStep'> & {
    readonly lineWeights?: LineWeights;
  };
  readonly contradictions: ContradictionConfig;
  /** 再開のときの事実ログ。 */
  readonly log?: FactLog;
}

export interface UnderstandRequest {
  readonly text: string;
  /** 話者が未定なら省く（4 で止め、事実は作らない）。 */
  readonly speaker?: PlayerId;
  readonly day: number;
  readonly swipeTarget?: PlayerId;
  readonly lastSpeaker?: PlayerId;
  /** 音声認識の信頼度（0〜1）。これより高い確信度の事実は作らない（低ければ確認待ちにする）。 */
  readonly heard?: number;
}

export interface Timed<T> {
  readonly value: T;
  readonly ms: number;
}

/** 推理の要約（変化を比べる単位）。 */
export interface InferenceSummary {
  /** 表示用の人狼度。 */
  readonly wolf: Readonly<Record<PlayerId, number>>;
  readonly status: Readonly<Record<PlayerId, string>>;
  readonly claimTruth: Readonly<Record<string, Readonly<Record<PlayerId, number>>>>;
  readonly findings: readonly Finding[];
  readonly lines: readonly Line[];
  readonly zero: boolean;
  readonly insufficient: boolean;
}

export interface InferenceDelta {
  /** 変わった人の表示用の人狼度と状態。 */
  readonly wolf: Readonly<Record<PlayerId, { readonly display: number; readonly status: string }>>;
  readonly claimTruth: InferenceSummary['claimTruth'] | undefined;
  readonly addedFindings: readonly Finding[];
  readonly removedFindings: readonly Finding[];
  readonly lines: readonly Line[] | undefined;
  readonly zero: boolean;
  readonly insufficient: boolean;
  /** 事実の数（どの時点の推理か）。 */
  readonly logLength: number;
}

const findingKey = (f: Finding) => `${f.id}|${f.players.join(',')}|${JSON.stringify(f.params)}`;
const round3 = (x: number) => Math.round(x * 1000) / 1000;

export function diffSummary(
  prev: InferenceSummary | undefined,
  next: InferenceSummary,
  logLength: number,
): InferenceDelta {
  const wolf: Record<PlayerId, { display: number; status: string }> = {};
  for (const [p, d] of Object.entries(next.wolf) as [PlayerId, number][])
    if (prev?.wolf[p] !== d || prev.status[p] !== next.status[p])
      wolf[p] = { display: d, status: next.status[p]! };
  const before = new Set(prev?.findings.map(findingKey));
  const after = new Set(next.findings.map(findingKey));
  return {
    wolf,
    claimTruth:
      JSON.stringify(prev?.claimTruth) === JSON.stringify(next.claimTruth) ? undefined : next.claimTruth,
    addedFindings: next.findings.filter((f) => !before.has(findingKey(f))),
    removedFindings: (prev?.findings ?? []).filter((f) => !after.has(findingKey(f))),
    lines: JSON.stringify(prev?.lines) === JSON.stringify(next.lines) ? undefined : next.lines,
    zero: next.zero,
    insufficient: next.insufficient,
    logLength,
  };
}

export class BrainCore {
  private log: FactLog;
  private board: Board;
  private readonly dict: Dictionary;
  private readonly classifier;
  private last: InferenceSummary | undefined;
  private knowledge: Knowledge;

  constructor(private readonly setup: BrainSetup) {
    this.knowledge = setup.knowledge;
    this.log = setup.log ?? [];
    this.board = buildBoard(setup.players, this.log);
    this.dict = compileDictionary(setup.dictionary ?? []);
    this.classifier = ruleClassifier(this.dict);
  }

  get factLog(): FactLog {
    return this.log;
  }

  /** あなたの知識を入れ替える（ソロで朝に占い・霊能の結果が増えたとき）。 */
  setKnowledge(k: Knowledge): void {
    this.knowledge = k;
  }

  /** 4: 表記をそろえて抽出し、分類する。話者が未定なら事実は作らない。 */
  async understand(req: UnderstandRequest): Promise<Timed<Understanding>> {
    const t0 = performance.now();
    const speaker = req.speaker ?? this.setup.players[0]!;
    const claimed = req.speaker !== undefined ? claimedRole(this.board, req.speaker) : undefined;
    const u = await understandUtterance(
      {
        text: req.text,
        speaker,
        day: req.day,
        names: this.setup.names,
        dictionary: this.dict,
        ...(claimed !== undefined ? { claimedRole: claimed } : {}),
        ...(req.swipeTarget !== undefined ? { swipeTarget: req.swipeTarget } : {}),
        ...(req.lastSpeaker !== undefined ? { lastSpeaker: req.lastSpeaker } : {}),
      },
      this.classifier,
    );
    const heard = req.heard;
    const capped =
      heard === undefined || heard >= AUTO_CONFIRM_CONFIDENCE
        ? u
        : {
            ...u,
            facts: u.facts.map((f) =>
              f.fact.kind === 'talk' || f.confidence <= heard
                ? f
                : { ...f, confidence: heard, status: 'pending' as const },
            ),
          };
    const value = req.speaker === undefined ? { ...capped, facts: [] as FactCandidate[] } : capped;
    return { value, ms: performance.now() - t0 };
  }

  /** 5: 事実を足す（確信度0.9以上は確定、それ未満は確認待ち。understand が決めた status のまま）。 */
  record(u: Pick<Understanding, 'facts'>, at: number, sourceUtteranceId?: string): Timed<FactEntry[]> {
    const t0 = performance.now();
    const r = recordUnderstanding(
      this.log,
      { ...(u as Understanding), facts: u.facts },
      {
        at,
        ...(sourceUtteranceId !== undefined ? { sourceUtteranceId } : {}),
      },
    );
    for (const e of r.entries) {
      this.board = advanceBoard(this.board, r.log.slice(0, r.log.indexOf(e) + 1), e);
    }
    this.log = r.log;
    return { value: r.entries, ms: performance.now() - t0 };
  }

  /** 手入力（定型ボタン）の事実を確定で足す。ID はログの続きで決める。 */
  addFacts(facts: readonly Fact[], at: number): FactEntry[] {
    const out: FactEntry[] = [];
    for (const fact of facts) {
      const r = append(this.log, fact, { at, confidence: 1 });
      this.log = r.log;
      this.board = advanceBoard(this.board, this.log, r.entry);
      out.push(r.entry);
    }
    return out;
  }

  /** 1つの発言から作った事実の話者を付け替える（取り消し＋新しい話者の事実。REAL-08）。 */
  reassignUtterance(sourceUtteranceId: string, speaker: PlayerId, at: number): FactEntry[] {
    const r = reassignUtterance(this.log, sourceUtteranceId, speaker, at);
    this.log = r.log;
    this.board = buildBoard(this.setup.players, this.log);
    return r.entries;
  }

  /** ほかの経路で決まった事実（定型ボタン・GM）をそのまま足す。 */
  appendEntries(entries: readonly FactEntry[]): void {
    this.log = [...this.log, ...entries];
    this.board = buildBoard(this.setup.players, this.log);
  }

  setStatus(id: FactId, status: 'confirmed' | 'rejected'): void {
    this.log = status === 'confirmed' ? confirm(this.log, id) : reject(this.log, id);
    this.board = buildBoard(this.setup.players, this.log);
  }

  retract(id: FactId, at: number): FactEntry {
    const r = retract(this.log, id, at);
    this.log = r.log;
    this.board = buildBoard(this.setup.players, this.log);
    return r.entry;
  }

  /** 最後に推理した結果の全体（振り返りのスナップショット用。APP-04）。 */
  /** 次の話者候補（最大2席。名指しされてまだ答えていない人、席順で次の人。設計 10.2）。席順は players の順。 */
  nextSpeakers(lastSpeaker: PlayerId | undefined, day?: number): PlayerId[] {
    return nextSpeakers(this.board, this.setup.players, lastSpeaker, day);
  }

  get summary(): InferenceSummary | undefined {
    return this.last;
  }

  /** 6: 盤面から推理し、前回から変わったところだけを返す。 */
  infer(): Timed<InferenceDelta> {
    const t0 = performance.now();
    const w = weighInference(this.board, this.knowledge, this.setup.regulation, {
      features: this.setup.weights.features,
      ...(this.setup.weights.hiddenRoleWeights
        ? { hiddenRoleWeights: this.setup.weights.hiddenRoleWeights }
        : {}),
      ...(this.setup.weights.displayStep !== undefined
        ? { displayStep: this.setup.weights.displayStep }
        : {}),
      ...(this.setup.weights.lineWeights ? { lineWeights: this.setup.weights.lineWeights } : {}),
    });
    const findings = detectContradictions({
      board: this.board,
      regulation: this.setup.regulation,
      config: this.setup.contradictions,
      knowledge: this.knowledge,
      inference: w.base,
    });
    const claimTruth = Object.fromEntries(
      Object.entries(w.claimTruth).map(([role, byPlayer]) => [
        role,
        Object.fromEntries(Object.entries(byPlayer).map(([p, x]) => [p, round3(x)])),
      ]),
    );
    const next: InferenceSummary = {
      wolf: Object.fromEntries(Object.entries(w.players).map(([p, a]) => [p, a.display])),
      status: Object.fromEntries(Object.entries(w.players).map(([p, a]) => [p, a.status])),
      claimTruth,
      findings,
      lines: topLines(this.board, this.setup.weights.lineWeights ?? DEFAULT_LINE_WEIGHTS, { limit: 5 }),
      zero: w.zero,
      insufficient: w.insufficient,
    };
    const delta = diffSummary(this.last, next, this.log.length);
    this.last = next;
    return { value: delta, ms: performance.now() - t0 };
  }
}

/**
 * 短い間に続いた依頼を、最後の1回にまとめる（設計 5.1 の 6）。
 * 待つ間に次の依頼が来たら、前の依頼は undefined で終わる。
 */
export function coalesce<T>(fn: () => T, waitMs: number) {
  let generation = 0;
  return async (): Promise<T | undefined> => {
    const mine = ++generation;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    if (mine !== generation) return undefined;
    return fn();
  };
}
