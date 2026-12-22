import type { CpuLineCategory } from '../content';
import type { Fact, PlayerId } from '../types';

/**
 * その日の会話の流れ（ADR 0024）。だれがいつ話したか・聞かれてまだ答えていないか・もう出た言い回しを持つ。
 * 盤面の統計はゲーム全体の合計なので、「さっきから黙っている」「まだ答えていない」などの今の話は、これで確かめる。
 * 同じラウンドで先に出た発言も足していくので、あとの人は前の人の発言を踏まえて話せる。
 */
export interface Conversation {
  /** 今日の発言の数。 */
  readonly talks: number;
  /** 今日、最後に話したのが何番目の発言か（話していなければ無い）。 */
  readonly lastTalk: ReadonlyMap<PlayerId, number>;
  /** 質問されて、そのあとまだ話していない人。 */
  readonly pending: ReadonlySet<PlayerId>;
  /** 今日、質問された回数。 */
  readonly asked: ReadonlyMap<PlayerId, number>;
  /** 今日、CPU が使ったセットの回数（だれが使ったかは問わない）。 */
  readonly sets: ReadonlyMap<string, number>;
  /** 今日、CPU が話したカテゴリの回数。 */
  readonly categories: ReadonlyMap<CpuLineCategory, number>;
  /** 今日、CPU が話した文（話した人と文の組）。 */
  readonly said: ReadonlySet<string>;
}

export const EMPTY_CONVERSATION: Conversation = {
  talks: 0,
  lastTalk: new Map(),
  pending: new Set(),
  asked: new Map(),
  sets: new Map(),
  categories: new Map(),
  said: new Set(),
};

/** CPU の発言のうち、会話の流れに残すもの。 */
export interface SaidLine {
  readonly speaker: PlayerId;
  readonly setId: string;
  readonly category: CpuLineCategory;
  readonly text: string;
}

const saidKey = (speaker: PlayerId, text: string) => `${speaker}\u0000${text}`;
const bump = <K>(m: ReadonlyMap<K, number>, k: K): Map<K, number> => new Map(m).set(k, (m.get(k) ?? 0) + 1);

/** 公開の事実を1件足す（日が変わったら忘れる）。 */
export function hearFact(c: Conversation, fact: Fact): Conversation {
  if (fact.kind === 'phase') return fact.phase === 'morning' ? EMPTY_CONVERSATION : c;
  if (fact.kind === 'talk') {
    const pending = new Set(c.pending);
    pending.delete(fact.by);
    const talks = c.talks + 1;
    return { ...c, talks, pending, lastTalk: new Map(c.lastTalk).set(fact.by, talks) };
  }
  if (fact.kind === 'relation' && fact.type === 'question')
    return { ...c, pending: new Set(c.pending).add(fact.to), asked: bump(c.asked, fact.to) };
  return c;
}

/** CPU のセリフを1つ足す（使った言い回しとして覚える）。 */
export function hearLine(c: Conversation, line: SaidLine): Conversation {
  return {
    ...c,
    sets: bump(c.sets, line.setId),
    categories: bump(c.categories, line.category),
    said: new Set(c.said).add(saidKey(line.speaker, line.text)),
  };
}

/** その日の事実（ログの順）と CPU のセリフから、会話の流れを作る。 */
export function conversationOf(facts: Iterable<Fact>, lines: Iterable<SaidLine> = []): Conversation {
  let c = EMPTY_CONVERSATION;
  for (const f of facts) c = hearFact(c, f);
  for (const l of lines) c = hearLine(c, l);
  return c;
}

export const alreadySaid = (c: Conversation, speaker: PlayerId, text: string): boolean =>
  c.said.has(saidKey(speaker, text));

/** 黙っているとみなす、ほかの人の発言の数（生きている人1人あたり）。およそ2ラウンド分。 */
export const QUIET_TALKS_PER_PLAYER = 1.6;

/** さっきから黙っているか（最後に話してから、ほかの人の発言が約2ラウンド分続いた）。 */
export function isQuietNow(c: Conversation, p: PlayerId, alive: number): boolean {
  return c.talks - (c.lastTalk.get(p) ?? 0) >= alive * QUIET_TALKS_PER_PLAYER;
}

/** いま質問してよい相手か（返事を待っている人と、今日もう2回聞かれた人は避ける）。 */
export const canAsk = (c: Conversation, p: PlayerId): boolean =>
  !c.pending.has(p) && (c.asked.get(p) ?? 0) < 2;
