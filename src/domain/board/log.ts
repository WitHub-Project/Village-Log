import { invariant } from '../shared/assert';
import { factId, type Fact, type FactEntry, type FactId, type FactStatus, type PlayerId } from '../types';

/** 事実ログ。追加だけを許す（状態の確認待ち → 確定・却下の変更だけは置き換える）。 */
export type FactLog = readonly FactEntry[];

export interface AppendOptions {
  /** 記録した時刻（エポックミリ秒）。 */
  readonly at: number;
  /** 既定は confirmed（手入力・GM・定型ボタン）。自動抽出で確信度が低いものは pending。 */
  readonly status?: Exclude<FactStatus, 'rejected'>;
  readonly sourceUtteranceId?: string;
  readonly confidence?: number;
}

export interface Appended {
  readonly log: FactLog;
  readonly entry: FactEntry;
}

/** 次の事実の ID。ログは追加だけなので、件数から決まる。 */
export function nextFactId(log: FactLog): FactId {
  return factId(`f${log.length + 1}`);
}

export function findEntry(log: FactLog, id: FactId): FactEntry | undefined {
  return log.find((e) => e.id === id);
}

/** 事実を1件足す。 */
export function append(log: FactLog, fact: Fact, opts: AppendOptions): Appended {
  invariant(fact.kind !== 'retract', '取り消しは retract() で足す');
  const entry: FactEntry = {
    id: nextFactId(log),
    at: opts.at,
    fact,
    status: opts.status ?? 'confirmed',
    ...(opts.sourceUtteranceId !== undefined ? { sourceUtteranceId: opts.sourceUtteranceId } : {}),
    ...(opts.confidence !== undefined ? { confidence: opts.confidence } : {}),
  };
  return { log: [...log, entry], entry };
}

/** 取り消された事実の ID。 */
export function retractedIds(log: FactLog): ReadonlySet<FactId> {
  const ids = new Set<FactId>();
  for (const e of log) if (e.fact.kind === 'retract' && e.status === 'confirmed') ids.add(e.fact.factId);
  return ids;
}

/** 事実を取り消す（取り消しの事実を足す）。取り消し済み・取り消しそのものは取り消せない。 */
export function retract(log: FactLog, target: FactId, at: number): Appended {
  const t = findEntry(log, target);
  invariant(t, `取り消す事実がない: ${target}`);
  invariant(t.fact.kind !== 'retract', '取り消しは取り消せない');
  invariant(!retractedIds(log).has(target), `取り消し済み: ${target}`);
  const entry: FactEntry = {
    id: nextFactId(log),
    at,
    fact: { kind: 'retract', factId: target },
    status: 'confirmed',
  };
  return { log: [...log, entry], entry };
}

function setStatus(log: FactLog, id: FactId, status: 'confirmed' | 'rejected'): FactLog {
  const i = log.findIndex((e) => e.id === id);
  invariant(i >= 0, `事実がない: ${id}`);
  const e = log[i]!;
  invariant(e.status === 'pending', `確認待ちではない: ${id}`);
  const next = [...log];
  next[i] = { ...e, status };
  return next;
}

/** 確認待ちを確定する。 */
export function confirm(log: FactLog, id: FactId): FactLog {
  return setStatus(log, id, 'confirmed');
}

/** 確認待ちを却下する。 */
export function reject(log: FactLog, id: FactId): FactLog {
  return setStatus(log, id, 'rejected');
}

/** 主体を差し替えた事実。主体のない事実（死亡・段階・取り消し）は差し替えられない。 */
export function withActor(fact: Fact, actor: PlayerId): Fact {
  switch (fact.kind) {
    case 'relation':
      return { ...fact, from: actor };
    case 'execute':
    case 'attack':
    case 'suddenDeath':
    case 'phase':
    case 'retract':
      throw new Error(`主体のない事実の話者は付け替えられない: ${fact.kind}`);
    default:
      return { ...fact, by: actor };
  }
}

/** 話者を付け替える（取り消し＋新しい話者の事実。設計 4・10.2-5）。 */
export function reassignSpeaker(
  log: FactLog,
  id: FactId,
  speaker: PlayerId,
  at: number,
): { log: FactLog; retracted: FactEntry; added: FactEntry } {
  const original = findEntry(log, id);
  invariant(original, `事実がない: ${id}`);
  const replaced = withActor(original.fact, speaker);
  const r = retract(log, id, at);
  const a = append(r.log, replaced, {
    at,
    status: original.status === 'rejected' ? 'pending' : original.status,
    ...(original.sourceUtteranceId !== undefined ? { sourceUtteranceId: original.sourceUtteranceId } : {}),
    ...(original.confidence !== undefined ? { confidence: original.confidence } : {}),
  });
  return { log: a.log, retracted: r.entry, added: a.entry };
}

/**
 * 1つの発言から作った事実の話者を、まとめて付け替える（REAL-08）。却下・取り消し済み・主体のない事実と、
 * すでに新しい話者のものは飛ばす。足した事実（取り消しと新しい事実）を順に返す。
 */
export function reassignUtterance(
  log: FactLog,
  sourceUtteranceId: string,
  speaker: PlayerId,
  at: number,
): { log: FactLog; entries: FactEntry[] } {
  const gone = retractedIds(log);
  const targets = log.filter(
    (e) =>
      e.sourceUtteranceId === sourceUtteranceId &&
      e.status !== 'rejected' &&
      !gone.has(e.id) &&
      actorOf(e.fact) !== undefined &&
      actorOf(e.fact) !== speaker,
  );
  let cur = log;
  const entries: FactEntry[] = [];
  for (const e of targets) {
    const r = reassignSpeaker(cur, e.id, speaker, at);
    cur = r.log;
    entries.push(r.retracted, r.added);
  }
  return { log: cur, entries };
}

const actorOf = (f: Fact): PlayerId | undefined =>
  'by' in f ? f.by : f.kind === 'relation' ? f.from : undefined;

/** 盤面に入れる事実（確定済み・取り消されていない・取り消しそのものではない）。ログの順。 */
export function effectiveEntries(log: FactLog): FactEntry[] {
  const retracted = retractedIds(log);
  return log.filter((e) => e.status === 'confirmed' && e.fact.kind !== 'retract' && !retracted.has(e.id));
}

export function confirmedFacts(log: FactLog): Fact[] {
  return effectiveEntries(log).map((e) => e.fact);
}

/** 確認待ち（取り消されていないもの）。 */
export function pendingEntries(log: FactLog): FactEntry[] {
  const retracted = retractedIds(log);
  return log.filter((e) => e.status === 'pending' && !retracted.has(e.id));
}
