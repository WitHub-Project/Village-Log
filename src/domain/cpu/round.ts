import { buildTable } from '../inference/enumerate';
import { premisesOf } from '../inference/premises';
import { applyFact, isAlive, type Board } from '../board';
import type {
  CpuLineCategory,
  CpuLineSet,
  Difficulty,
  PersonalityParams,
  UtteranceCategory,
} from '../content';
import { chance, type Rng } from '../gm/rng';
import type { Ballot } from '../rules/progress';
import {
  factId,
  RELATION_TYPES,
  type ClaimableRole,
  type Fact,
  type Gender,
  type Knowledge,
  type Personality,
  type PlayerId,
  type RelationType,
  type Regulation,
  type Role,
} from '../types';
import { utteranceCategoryOf } from '../utterance/categories';
import {
  alreadySaid,
  EMPTY_CONVERSATION,
  hearFact,
  hearLine,
  type Conversation,
  type SaidLine,
} from './conversation';
import { blunder, profileOf } from './difficulty';
import {
  decideIntent,
  orderIntents,
  replyIntent,
  type Addressed,
  type CpuIntent,
  type QuestionTopic,
} from './intent';
import { chooseLine, type ChosenLine } from './lines';
import { isThreatened } from './policy';
import { QUESTION_TOPICS, situationCandidates, STANCE_OF_SET, type SituationEvents } from './situations';
import { cpuView, type CpuView, type ViewOptions } from './view';

/**
 * 1ラウンドの組み立て（仕様 6.5、設計 5.2。CPU-13）。各 CPU は0〜1回話す。
 * 順番は CO・結果報告 → 名指しされた人の回答 → 疑い・質問 → 同調・まとめ（意図の優先度）。
 * セリフの中身は、選んだ文が実際に言ったこと（セットの分類と差し込んだ人）から事実にする。自分のセリフを解析し直さない。
 * 名指しされた CPU は、次のラウンドで必ず答える。
 */

export interface CpuSeat {
  readonly id: PlayerId;
  readonly personality: Personality;
  readonly params: PersonalityParams;
  readonly gender: Gender;
  readonly knowledge: Knowledge;
  /** 騙りの方針（planFakeClaims）。 */
  readonly fakeAs?: ClaimableRole | null;
  /** この CPU だけの難易度（なければラウンドの難易度）。 */
  readonly difficulty?: Difficulty;
}

export interface RoundInput {
  readonly board: Board;
  readonly regulation: Regulation;
  /** 生きている CPU。 */
  readonly cpus: readonly CpuSeat[];
  /** 席順（同じ優先度の発言の順番）。 */
  readonly seats: readonly PlayerId[];
  readonly round: number;
  readonly lastRound?: boolean;
  /** 前のラウンドまでに名指しされ、まだ答えていないこと。 */
  readonly addressed?: ReadonlyMap<PlayerId, readonly Addressed[]>;
  /** CPU ごとの、最近使ったセット（セット ID → 何ラウンド前か）。 */
  readonly recentSets?: ReadonlyMap<PlayerId, ReadonlyMap<string, number>>;
  readonly events?: SituationEvents;
  /** 今日の、このラウンドの前までの会話の流れ。 */
  readonly conversation?: Conversation;
  readonly ballots?: readonly Ballot[];
  readonly you?: PlayerId;
  readonly sets: readonly CpuLineSet[];
  readonly view: ViewOptions;
  readonly difficulty?: Difficulty;
  /** CPU ごとの乱数（GM が derive(seed, 'talk', 日, ラウンド, 席) で作る）。 */
  readonly rngOf: (cpu: PlayerId) => Rng;
  readonly nameOf: (p: PlayerId) => string;
}

export interface CpuUtterance {
  readonly speaker: PlayerId;
  readonly intent: CpuIntent;
  readonly line: ChosenLine;
  /** 盤面に足す事実（発言したこと・CO・結果・関係など）。 */
  readonly facts: readonly Fact[];
}

export interface RoundResult {
  readonly utterances: readonly CpuUtterance[];
  /** 必ず話すはずが、文にできなかった意図（自動対戦で数える）。 */
  readonly failures: readonly CpuIntent[];
  /** 次のラウンドで答える名指し。 */
  readonly addressed: ReadonlyMap<PlayerId, readonly Addressed[]>;
  /** 更新した、最近使ったセット。 */
  readonly recentSets: ReadonlyMap<PlayerId, ReadonlyMap<string, number>>;
  readonly views: Readonly<Record<PlayerId, CpuView>>;
}

const RELATIONS = RELATION_TYPES as readonly UtteranceCategory[];
const isRelation = (u: UtteranceCategory): u is RelationType => RELATIONS.includes(u);

/** 選んだ文が言ったことを事実にする（言わなかった結果・宣言は、次のラウンドに残る）。 */
export function factsOfLine(
  day: number,
  intent: CpuIntent,
  set: CpuLineSet,
  line: ChosenLine,
  trueRole: Role,
): Fact[] {
  const by = intent.self;
  const facts: Fact[] = [{ kind: 'talk', day, by, mentions: line.mentions }];
  const said = (p: PlayerId | undefined) => p !== undefined && line.mentions.includes(p);
  const u = line.utterance;
  if (u === 'co') {
    const role = intent.claimRole ?? (set.roles.trueRoles?.length === 1 ? set.roles.trueRoles[0] : undefined);
    if (role && (role === trueRole || role === intent.claimRole)) facts.push({ kind: 'co', day, by, role });
  } else if (u === 'nonCo') facts.push({ kind: 'nonCo', day, by });
  else if (u === 'coWithdraw') facts.push({ kind: 'coWithdraw', day, by });
  else if (u === 'guardReport' && said(intent.target))
    facts.push({ kind: 'guardClaim', day, by, target: intent.target! });
  else if (u === 'voteDeclare' && intent.voteFor !== undefined && said(intent.voteFor))
    facts.push({ kind: 'voteDeclare', day, by, target: intent.voteFor });
  else if (isRelation(u) && line.mentions[0] !== undefined)
    facts.push({ kind: 'relation', day, from: by, to: line.mentions[0], type: u });
  else if (u === 'changeOpinion' && STANCE_OF_SET[set.id] && line.mentions[0] !== undefined)
    facts.push({ kind: 'relation', day, from: by, to: line.mentions[0], type: STANCE_OF_SET[set.id]! });
  // 結果は、CO や結果報告の文がその人の名前を出したときだけ
  const r = intent.result;
  if (r && (set.category === 'roleCo' || set.category === 'resultReport') && said(r.target))
    facts.push({ kind: r.kind, day, by, target: r.target, result: r.color });
  return facts;
}

const lineOf = (u: CpuUtterance): SaidLine => ({
  speaker: u.speaker,
  setId: u.line.setId,
  category: u.intent.category,
  text: u.line.text,
});

/** 同じ文しか出てこないとき、ほかのカテゴリで話し直す回数。 */
const RETRIES = 3;

/**
 * 1ラウンド分の CPU の発言を組み立てる。見立て（推理）はラウンドの始めの盤面で1回だけ作り、
 * 順番もそこで決めるが、何を言うかは、同じラウンドで先に出た発言を踏まえて決める（同じ質問の重なりや、
 * 答えたばかりの人への催促を避ける。ADR 0024）。
 */
export function runRound(input: RoundInput): RoundResult {
  const { board, regulation } = input;
  const table = buildTable(premisesOf(board), regulation);
  const views: Record<PlayerId, CpuView> = {};
  const seatOf = new Map(input.cpus.map((c) => [c.id, c]));
  let live = board;
  let talk = input.conversation ?? EMPTY_CONVERSATION;
  let ballots = input.ballots ?? [];
  const nextAddressed = new Map<PlayerId, Addressed[]>();
  for (const [p, list] of input.addressed ?? []) nextAddressed.set(p, [...list]);

  const decide = (cpu: CpuSeat, avoid?: ReadonlySet<CpuLineCategory>): CpuIntent => {
    const difficulty = cpu.difficulty ?? input.difficulty;
    const intent = decideIntent(
      {
        board: live,
        regulation,
        view: views[cpu.id]!,
        personality: cpu.params,
        rng: input.rngOf(cpu.id),
        ...(difficulty ? { difficulty } : {}),
      },
      {
        round: input.round,
        ...(input.lastRound ? { lastRound: true } : {}),
        addressed: input.addressed?.get(cpu.id) ?? [],
        ...(cpu.fakeAs !== undefined ? { fakeAs: cpu.fakeAs } : {}),
        ballots,
        ...(input.you !== undefined ? { you: input.you } : {}),
        ...(input.events?.powerPlay ? { powerPlay: true } : {}),
        conversation: talk,
        ...(avoid ? { avoid } : {}),
      },
    );
    // 初級の人狼は、ときどきわざと矛盾したことを言う
    return blunder(
      intent,
      live,
      cpu.knowledge,
      input.rngOf(cpu.id),
      profileOf(difficulty).blunderRate,
      avoid,
    );
  };

  for (const cpu of input.cpus) {
    const difficulty = cpu.difficulty ?? input.difficulty;
    views[cpu.id] = cpuView(
      board,
      regulation,
      cpu.knowledge,
      { ...input.view, ...(difficulty ? { difficulty } : {}) },
      table,
    );
  }
  const order = orderIntents(
    input.cpus.map((cpu) => decide(cpu)),
    input.seats,
  ).map((i) => i.self);

  const utterances: CpuUtterance[] = [];
  const failures: CpuIntent[] = [];
  const recent = new Map<PlayerId, Map<string, number>>();
  for (const cpu of input.cpus) {
    const before = input.recentSets?.get(cpu.id) ?? new Map<string, number>();
    recent.set(cpu.id, new Map([...before].map(([id, n]) => [id, n + 1])));
  }

  const speak = (id: PlayerId) => {
    const cpu = seatOf.get(id)!;
    const avoid = new Set<CpuLineCategory>();
    for (let attempt = 0; attempt <= RETRIES; attempt++) {
      const intent = decide(cpu, avoid);
      if (!intent.speak && !intent.mustSpeak) break;
      const candidates = situationCandidates(
        {
          board: live,
          view: views[id]!,
          intent,
          events: {
            ...input.events,
            conversation: talk,
            round: input.round,
            wolves: regulation.roles.werewolf,
          },
          ...(input.you !== undefined ? { you: input.you } : {}),
        },
        input.sets,
      );
      const line = chooseLine({
        intent,
        candidates,
        personality: cpu.personality,
        gender: cpu.gender,
        recentSets: recent.get(id)!,
        heardSets: talk.sets,
        rng: input.rngOf(id),
        nameOf: input.nameOf,
      });
      if (!line) {
        if (intent.mustSpeak) {
          failures.push(intent);
          break;
        }
        avoid.add(intent.category);
        continue;
      }
      // 今日もう言った文しか出てこなければ、ほかの話にする（それもなければ黙る）
      if (!intent.mustSpeak && alreadySaid(talk, id, line.text)) {
        avoid.add(intent.category);
        continue;
      }
      const set = input.sets.find((s) => s.id === line.setId)!;
      const facts = factsOfLine(board.day, intent, set, line, cpu.knowledge.role ?? 'villager');
      const u: CpuUtterance = { speaker: id, intent, line, facts };
      utterances.push(u);
      recent.get(id)!.set(line.setId, 0);
      settle(nextAddressed, u, input.you);
      for (const f of facts) {
        live = applyFact(live, factId(`r${live.applied.length}`), f);
        talk = hearFact(talk, f);
        if (f.kind === 'voteDeclare')
          ballots = [...ballots.filter((b) => b.by !== f.by), { by: f.by, target: f.target }];
        // 名指しされた CPU は次のラウンドで答える
        if (f.kind === 'relation' && (f.type === 'question' || f.type === 'suspect') && seatOf.has(f.to))
          nextAddressed.set(f.to, [
            ...(nextAddressed.get(f.to) ?? []),
            {
              from: f.from,
              kind: f.type,
              ...(QUESTION_TOPICS[line.setId] ? { topic: QUESTION_TOPICS[line.setId]! } : {}),
            },
          ]);
      }
      talk = hearLine(talk, lineOf(u));
      break;
    }
  };
  for (const id of order) speak(id);
  // 投票先の宣言が集まってしまった人は、まだ話していなければ最後に口を開く（騎士の CO など）
  if (input.lastRound)
    for (const cpu of input.cpus)
      if (!order.includes(cpu.id) && isThreatened(cpu.id, ballots) && decide(cpu).mustSpeak) speak(cpu.id);
  return { utterances, failures, addressed: nextAddressed, recentSets: recent, views };
}

/**
 * 答えた名指しを消す。1回の答えは、同じ話題を聞いたほかの CPU への答えにもなる（同じ答えをくり返さない）。
 * あなたの名指しには、別に答える。
 */
function settle(waiting: Map<PlayerId, Addressed[]>, u: CpuUtterance, you: PlayerId | undefined): void {
  const { intent } = u;
  if (!intent.mustSpeak) return;
  const list = waiting.get(u.speaker);
  if (!list) return;
  const objected = intent.category === 'object';
  const answered = intent.category === 'answer' || intent.topic !== undefined;
  if (!objected && !answered) return;
  // 疑いの根拠を答えたときは、だれに答えたかが対象に残らないので、話題で消す
  const rest = list.filter((a) => {
    if (a.from === intent.target) return false;
    if (a.from === you && intent.topic !== a.topic) return true;
    if (objected) return !(a.kind === 'suspect' || a.topic === 'accused');
    return !(a.kind === 'question' && a.topic === intent.topic);
  });
  if (rest.length) waiting.set(u.speaker, rest);
  else waiting.delete(u.speaker);
}

export interface ReplyInput {
  readonly board: Board;
  readonly regulation: Regulation;
  /** 生きている CPU。 */
  readonly cpus: readonly CpuSeat[];
  /** 席順（答える順番）。 */
  readonly seats: readonly PlayerId[];
  /** 質問したあなた。 */
  readonly you: PlayerId;
  /** 質問された CPU（1人か、みんな）。 */
  readonly to: readonly PlayerId[];
  /** 質問の話題（分からなければなし）。 */
  readonly topic?: QuestionTopic;
  readonly recentSets?: ReadonlyMap<PlayerId, ReadonlyMap<string, number>>;
  readonly events?: SituationEvents;
  /** 今日の、この質問までの会話の流れ。 */
  readonly conversation?: Conversation;
  readonly sets: readonly CpuLineSet[];
  readonly view: ViewOptions;
  readonly difficulty?: Difficulty;
  /** CPU ごとのセリフの乱数。 */
  readonly rngOf: (cpu: PlayerId) => Rng;
  /** 反応するかどうかの乱数。 */
  readonly rng: Rng;
  readonly nameOf: (p: PlayerId) => string;
}

export interface ReplyResult {
  readonly utterances: readonly CpuUtterance[];
  /** 次のラウンドで答える名指し（反応で疑われた人）。 */
  readonly addressed: ReadonlyMap<PlayerId, readonly Addressed[]>;
  readonly recentSets: ReadonlyMap<PlayerId, ReadonlyMap<string, number>>;
}

/**
 * あなたの質問への受け答え（UX-08）。ラウンドを待たずに、質問された CPU がすぐ答える。
 * 1人への質問なら、答えを聞いたほかの CPU が1人まで反応する:
 * 答えで名前の出た人を自分も疑っていれば同意し、そうでなく答えた人が怪しく見えていれば、答えた人を疑う。
 * みんなへの質問は、生きている CPU が席順に1人ずつ答える（反応はなし）。
 * 疑われた人は、次のラウンドで言い返す。
 */
export function runReply(input: ReplyInput): ReplyResult {
  const { board, regulation, you } = input;
  const table = buildTable(premisesOf(board), regulation);
  const seatOf = new Map(input.cpus.map((c) => [c.id, c]));
  const viewOf = (cpu: CpuSeat) => {
    const difficulty = cpu.difficulty ?? input.difficulty;
    return cpuView(
      board,
      regulation,
      cpu.knowledge,
      { ...input.view, ...(difficulty ? { difficulty } : {}) },
      table,
    );
  };
  const recent = new Map<PlayerId, Map<string, number>>();
  for (const cpu of input.cpus) {
    const before = input.recentSets?.get(cpu.id) ?? new Map<string, number>();
    recent.set(cpu.id, new Map(before));
  }
  const utterances: CpuUtterance[] = [];
  let live = board;
  let talk = input.conversation ?? EMPTY_CONVERSATION;
  const speak = (cpu: CpuSeat, view: CpuView, intent: CpuIntent): CpuUtterance | undefined => {
    const candidates = situationCandidates(
      {
        board: live,
        view,
        intent,
        events: { ...input.events, conversation: talk, wolves: regulation.roles.werewolf },
        you,
      },
      input.sets,
    );
    const line = chooseLine({
      intent,
      candidates,
      personality: cpu.personality,
      gender: cpu.gender,
      recentSets: recent.get(cpu.id)!,
      heardSets: talk.sets,
      rng: input.rngOf(cpu.id),
      nameOf: input.nameOf,
    });
    if (!line) return undefined;
    const set = input.sets.find((s) => s.id === line.setId)!;
    const facts = factsOfLine(board.day, intent, set, line, cpu.knowledge.role ?? 'villager');
    const u: CpuUtterance = { speaker: cpu.id, intent, line, facts };
    utterances.push(u);
    recent.get(cpu.id)!.set(line.setId, 0);
    for (const f of facts) {
      live = applyFact(live, factId(`r${live.applied.length}`), f);
      talk = hearFact(talk, f);
    }
    talk = hearLine(talk, lineOf(u));
    return u;
  };
  const make = (self: PlayerId, category: 'agree' | 'suspect', extra: Partial<CpuIntent>): CpuIntent => ({
    self,
    speak: true,
    mustSpeak: false,
    category,
    utterance: utteranceCategoryOf(category, ''),
    priority: 2,
    ...extra,
  });

  const asked = input.seats.filter((p) => input.to.includes(p) && seatOf.has(p));
  for (const id of asked) {
    const cpu = seatOf.get(id)!;
    const view = viewOf(cpu);
    const intent = replyIntent(
      { board, regulation, view, personality: cpu.params, rng: input.rngOf(id) },
      { from: you, kind: 'question', ...(input.topic ? { topic: input.topic } : {}) },
    );
    // 選んだ言い方で文にできなければ、ふつうの答えにする
    if (!speak(cpu, view, intent))
      speak(cpu, view, { ...intent, category: 'answer', utterance: 'answer', target: you });
  }

  const addressed = new Map<PlayerId, Addressed[]>();
  const answered = asked.length === 1 ? utterances.find((u) => u.speaker === asked[0]) : undefined;
  if (answered) {
    const a = answered.speaker;
    // 答えで名前の出た人（あなたと答えた人のほか）
    const named = answered.line.mentions.find((p) => p !== you && p !== a && isAlive(board, p));
    let best: { cpu: CpuSeat; view: CpuView; intent: CpuIntent; score: number } | undefined;
    for (const id of input.seats) {
      const cpu = seatOf.get(id);
      if (!cpu || id === a) continue;
      const view = viewOf(cpu);
      const seen = cpu.knowledge.role === 'werewolf' ? view.cover : view.truth;
      const mates = new Set(cpu.knowledge.wolfMates ?? []);
      const wolf = (p: PlayerId) => seen.result.wolf[p] ?? 0;
      const threshold = cpu.params.suspicionThreshold;
      let option: { intent: CpuIntent; score: number } | undefined;
      if (named !== undefined && named !== id && !mates.has(named) && wolf(named) >= threshold)
        option = { intent: make(id, 'agree', { target: a, target2: named }), score: wolf(named) };
      else if (!mates.has(a) && wolf(a) >= threshold)
        option = { intent: make(id, 'suspect', { target: a }), score: wolf(a) };
      if (option && (!best || option.score > best.score)) best = { cpu, view, ...option };
    }
    if (best && chance(input.rng, Math.max(0.5, best.cpu.params.speakProbability))) {
      const u = speak(best.cpu, best.view, best.intent);
      if (u && best.intent.category === 'suspect' && u.facts.some((f) => f.kind === 'relation'))
        addressed.set(a, [{ from: best.cpu.id, kind: 'suspect' }]);
    }
  }
  return { utterances, addressed, recentSets: recent };
}
