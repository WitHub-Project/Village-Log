import { isAlive, type Board } from '../board';
import type { CpuLineSet, Difficulty, PersonalityParams, UtteranceCategory } from '../content';
import type { Rng } from '../gm/rng';
import { buildTable, type EnumerationTable } from '../inference/enumerate';
import { premisesOf } from '../inference/premises';
import type { Ballot } from '../rules/progress';
import {
  RELATION_TYPES,
  type ClaimableRole,
  type Fact,
  type Gender,
  type Knowledge,
  type Personality,
  type PlayerId,
  type Regulation,
  type RelationType,
  type Role,
} from '../types';
import { bump, EMPTY_CONVERSATION, hearFact, type Conversation } from './conversation';
import { blunder, profileOf } from './difficulty';
import {
  dueIntent,
  openIntent,
  replyIntent,
  type Addressed,
  type CpuIntent,
  type QuestionTopic,
} from './intent';
import { chooseLine, OTHERS_PENALTY, OWN_PENALTY, recencyPenalty, type ChosenLine } from './lines';
import { temperOf, type PolicyContext } from './policy';
import { reactionIntent, reactionWeight } from './reaction';
import {
  OPEN_QUESTIONS,
  QUESTION_TOPICS,
  situationCandidates,
  STANCE_OF_SET,
  type Cue,
  type SituationEvents,
} from './situations';
import { reactFactor, temperamentOf, type Temperament } from './temperament';
import { cpuView, type CpuView, type ViewOptions } from './view';

/**
 * 議論の組み立て（仕様 6.5、設計 5.2。UX-15・ADR 0025）。発言は1つずつ進む。
 * 1つ出るたびに、生きている CPU がその発言を聞いた盤面で「話したさ」を出し、いちばん話したい1人が話す。
 * 話したさは、向けられたことへの返事 → CO・結果報告 → 直前の発言への反応 → 自分から出す話題 の順に強い。
 * セリフの中身は、選んだ文が実際に言ったこと（セットの分類と差し込んだ人）から事実にする。自分のセリフを解析し直さない。
 */

export interface CpuSeat {
  readonly id: PlayerId;
  readonly personality: Personality;
  readonly params: PersonalityParams;
  readonly gender: Gender;
  /** キャラの副題（同じ性格の中での話し方の違い）。 */
  readonly subtitle?: string;
  readonly knowledge: Knowledge;
  /** 騙りの方針（planFakeClaims）。 */
  readonly fakeAs?: ClaimableRole | null;
  /** 騙る前に様子を見るか（waitsToFake）。 */
  readonly waits?: boolean;
  /** この CPU だけの難易度（なければゲームの難易度）。 */
  readonly difficulty?: Difficulty;
}

export interface CpuUtterance {
  readonly speaker: PlayerId;
  /** 話しかけた相手（みんなに向けた発言ならなし）。 */
  readonly to?: PlayerId;
  readonly intent: CpuIntent;
  readonly line: ChosenLine;
  /** 盤面に足す事実（発言したこと・CO・結果・関係など）。 */
  readonly facts: readonly Fact[];
}

// ---- 選んだ文が言ったこと ----

const RELATIONS = RELATION_TYPES as readonly UtteranceCategory[];
const isRelation = (u: UtteranceCategory): u is RelationType => RELATIONS.includes(u);

/** 言い返しながら、疑う理由を聞き返しているセット。 */
const ASKS_REASON: ReadonlySet<string> = new Set(['L-110', 'L-121', 'L-149']);
/** {対象2} を疑っていると言うセット（疑い先・投票先を答える、疑いに乗る）。 */
const SUSPECTS_SECOND: ReadonlySet<string> = new Set(['L-101', 'L-153', 'L-154']);
/** {対象} を本物の占い師だと言うセット。 */
const TRUSTS_SEER: ReadonlySet<string> = new Set(['L-201', 'L-204', 'L-205', 'L-206', 'L-207']);

/** {対象} を本物の占い師だと言うセットと、偽物だと言うセット。 */
const CALLS_SEER_REAL: ReadonlySet<string> = new Set([...TRUSTS_SEER, 'L-104', 'L-155']);
const CALLS_SEER_FAKE: ReadonlySet<string> = new Set(['L-066', 'L-113', 'L-114', 'L-202', 'L-209']);

/** 自分の考えを言ったことになるカテゴリ。 */
const OPINION_CATEGORIES: ReadonlySet<string> = new Set([
  'suspect',
  'defend',
  'proposeProgress',
  'requestTarget',
  'truthAnalysis',
  'lineAnalysis',
  'breakdownAnalysis',
  'changeOpinion',
]);
/** 答え・同意・投票宣言のうち、自分の考えを言うセット（「みんなに合わせる」だけの宣言は入れない）。 */
const OPINION_SETS: ReadonlySet<string> = new Set([
  ...['L-101', 'L-103', 'L-104', 'L-153', 'L-154', 'L-155', 'L-163'],
  ...['L-047', 'L-048', 'L-049', 'L-051', 'L-053', 'L-054', 'L-055', 'L-056'],
]);
/** 発言が、その人の考えを言ったものか。あなたの発言は、投票先を言ったかで見る（疑い・庇いは盤面で分かる）。 */
const givesOpinion = ({ facts, utterance: u }: Heard): boolean =>
  u
    ? OPINION_CATEGORIES.has(u.line.utterance) || OPINION_SETS.has(u.line.setId)
    : facts.some((f) => f.kind === 'voteDeclare');

/** 話しかけた相手。返事と反応は言われた相手、質問とあなたへの反応は名前を出した人。 */
export function addresseeOf(intent: CpuIntent, set: CpuLineSet, line: ChosenLine): PlayerId | undefined {
  if (intent.reply) return intent.reply.from;
  if (set.id === 'L-149') return intent.target;
  if (set.category === 'question') return line.mentions[0];
  if (set.category === 'agree' || set.category === 'object' || set.category === 'answer')
    return intent.target;
  if (set.category === 'userReaction') return line.mentions[0];
  return undefined;
}

/** 選んだ文が言ったことを事実にする（言わなかった結果・宣言は、あとの発言に残る）。 */
export function factsOfLine(
  day: number,
  intent: CpuIntent,
  set: CpuLineSet,
  line: ChosenLine,
  trueRole: Role,
): Fact[] {
  const by = intent.self;
  const facts: Fact[] = [{ kind: 'talk', day, by, mentions: line.mentions }];
  const said = (p: PlayerId | undefined): p is PlayerId => p !== undefined && line.mentions.includes(p);
  const relate = (to: PlayerId | undefined, type: RelationType) => {
    if (to !== undefined && to !== by) facts.push({ kind: 'relation', day, from: by, to, type });
  };
  const u = line.utterance;
  if (u === 'co') {
    const role = intent.claimRole ?? (set.roles.trueRoles?.length === 1 ? set.roles.trueRoles[0] : undefined);
    if (role && (role === trueRole || role === intent.claimRole)) facts.push({ kind: 'co', day, by, role });
  } else if (u === 'nonCo') facts.push({ kind: 'nonCo', day, by });
  else if (u === 'coWithdraw') facts.push({ kind: 'coWithdraw', day, by });
  else if (u === 'guardReport' && said(intent.target))
    facts.push({ kind: 'guardClaim', day, by, target: intent.target });
  else if (u === 'voteDeclare' && said(intent.voteFor))
    facts.push({ kind: 'voteDeclare', day, by, target: intent.voteFor });
  else if (u === 'answer' || u === 'object' || u === 'agree' || u === 'question')
    // だれに言ったか。文に出てくる名前（「わたしも〇〇さんが…」の〇〇さん）とは限らない
    relate(addresseeOf(intent, set, line), u);
  else if (isRelation(u)) relate(line.mentions[0], u);
  else if (u === 'changeOpinion' && STANCE_OF_SET[set.id]) relate(line.mentions[0], STANCE_OF_SET[set.id]!);
  if (SUSPECTS_SECOND.has(set.id)) relate(line.mentions[0], 'suspect');
  if (set.id === 'L-103' && said(intent.target2))
    facts.push({ kind: 'voteDeclare', day, by, target: intent.target2 });
  // 結果は、CO や結果報告の文がその人の名前を出したときだけ（聞かれて言い直したときは足さない）
  const r = intent.result;
  if (r && !intent.reply && (set.category === 'roleCo' || set.category === 'resultReport') && said(r.target))
    facts.push({ kind: r.kind, day, by, target: r.target, result: r.color });
  return facts;
}

// ---- 聞いたことの記憶 ----

/** まだ返していないこと（だれが・何に）。 */
export interface Thread {
  readonly to: PlayerId;
  readonly item: Addressed;
  /** 言われたのは、きょう何番目の発言か。 */
  readonly at: number;
}

/** 議論の記憶（全員が同じ発言を聞くので1つでよい）。値として扱い、hear が新しい記憶を返す。 */
export interface TalkMemory extends Conversation {
  readonly day: number;
  /** ゲームを通した発言の数（最近使ったセットの減点に使う）。 */
  readonly total: number;
  /** 直前の発言。 */
  readonly cue?: Cue;
  /** いまの話題になってからの発言の数（長くなるほど反応を控える）。 */
  readonly since: number;
  readonly threads: readonly Thread[];
  /** みんなへの問いかけで、まだ答えを待っているもの。 */
  readonly open?: {
    readonly by: PlayerId;
    readonly asks: NonNullable<Cue['asks']>;
    readonly answers: number;
  };
  /** きょう言われた文（セットと差し込んだ人）。 */
  readonly said: ReadonlySet<string>;
  /** セット → 最後に使われた発言の番号。`人|セット` は、その人が使ったもの。 */
  readonly used: ReadonlyMap<string, number>;
  /** 人 → きょう言い返した数。 */
  readonly objections: ReadonlyMap<PlayerId, number>;
  /** 人 → 本物だと言った占い師（最後に言った人。日をまたいでも覚えている）。偽物だと言ったら消える。 */
  readonly vouches: ReadonlyMap<PlayerId, PlayerId>;
  /** 人 → 偽物だと言った占い師（日をまたいでも覚えている）。本物だと言ったら消える。 */
  readonly disowns: ReadonlyMap<PlayerId, ReadonlySet<PlayerId>>;
  /** 人 → きょう最後に怪しいと言った相手。反論を受け入れたり、庇ったりしたら消える。 */
  readonly accuses: ReadonlyMap<PlayerId, PlayerId>;
  /** 2人 → きょうの言い合いの数。 */
  readonly exchanges: ReadonlyMap<string, number>;
}

export function emptyMemory(day: number, before?: TalkMemory): TalkMemory {
  return {
    ...EMPTY_CONVERSATION,
    day,
    total: before?.total ?? 0,
    since: 0,
    threads: [],
    said: new Set(),
    used: before?.used ?? new Map(),
    objections: new Map(),
    vouches: before?.vouches ?? new Map(),
    opined: before?.opined ?? new Set(),
    disowns: before?.disowns ?? new Map(),
    accuses: new Map(),
    exchanges: new Map(),
  };
}

const pairOf = (a: PlayerId, b: PlayerId) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const saidKey = (setId: string, mentions: readonly PlayerId[]) => `${setId}|${mentions.join('|')}`;

/** 聞こえた発言。CPU のセリフは文まで、あなたの発言（と再開したときの記録）は事実だけ分かる。 */
export interface Heard {
  readonly speaker: PlayerId;
  readonly facts: readonly Fact[];
  readonly utterance?: CpuUtterance;
  /** 自分から出した話題か。 */
  readonly opener?: boolean;
}

/** 発言を、次の人が反応する手がかりにする。大事なことから見る（結果 → CO → 投票宣言 → 疑い → 庇い → その他）。 */
export function cueOf(heard: Heard): Cue {
  const { speaker, facts, utterance: u } = heard;
  const setId = u?.line.setId;
  const base = {
    speaker,
    ...(setId !== undefined ? { setId } : {}),
    ...(u?.to !== undefined ? { to: u.to } : {}),
    ...(setId !== undefined && OPEN_QUESTIONS[setId] ? { asks: OPEN_QUESTIONS[setId] } : {}),
  };
  const result = facts.find((f) => f.kind === 'divine' || f.kind === 'medium');
  if (result && (result.kind === 'divine' || result.kind === 'medium'))
    return {
      ...base,
      act: result.kind === 'divine' ? 'divineReport' : 'mediumReport',
      about: result.target,
      color: result.result,
    };
  if (facts.some((f) => f.kind === 'co')) return { ...base, act: 'co' };
  const vote = facts.find((f) => f.kind === 'voteDeclare');
  if (vote?.kind === 'voteDeclare') return { ...base, act: 'voteDeclare', about: vote.target };
  const relations = facts.filter((f) => f.kind === 'relation');
  if (u) {
    const act = u.line.utterance;
    const suspected = relations.find((r) => r.type === 'suspect')?.to;
    if (u.line.setId === 'L-190') return { ...base, act: 'suspect', about: u.line.mentions[0]! };
    const about =
      act === 'answer' || act === 'agree'
        ? suspected
        : act === 'question'
          ? u.line.mentions[1]
          : act === 'object'
            ? undefined
            : act === 'truthAnalysis'
              ? TRUSTS_SEER.has(u.line.setId)
                ? u.line.mentions[0]
                : undefined
              : u.line.mentions[0];
    return { ...base, act, ...(about !== undefined ? { about } : {}) };
  }
  for (const type of ['suspect', 'defend'] as const) {
    const r = relations.find((x) => x.type === type);
    if (r) return { ...base, act: type, about: r.to };
  }
  const r = relations[0];
  if (r) return { ...base, act: r.type, to: r.to };
  return { ...base, act: 'chat' };
}

/** 発言を1つ聞いて、記憶を新しくする。 */
export function hear(memory: TalkMemory, heard: Heard): TalkMemory {
  const { speaker, facts, utterance: u } = heard;
  const setId = u?.line.setId;
  const cue = cueOf(heard);
  const talk: Fact = { kind: 'talk', day: memory.day, by: speaker, mentions: [] };
  const flow = [talk, ...facts.filter((f) => f.kind !== 'talk')].reduce<Conversation>(hearFact, memory);
  const at = flow.talks;

  // 返したことは消す。返事でなくても、相手に答え・反論を向けたら返したとみなす
  const answered = new Set<PlayerId>();
  if (u?.intent.reply) answered.add(u.intent.reply.from);
  for (const f of facts)
    if (f.kind === 'relation' && (f.type === 'answer' || f.type === 'object')) answered.add(f.to);
  // 黒の結果には、だれに聞かれても1回言い返せば足りる
  const onBlack = (item: Addressed | undefined) => item?.kind === 'black' || item?.topic === 'accused';
  const denied = onBlack(u?.intent.reply);
  const threads = memory.threads.filter(
    (t) => t.to !== speaker || !(answered.has(t.item.from) || (denied && onBlack(t.item))),
  );

  // だれかに向けたことは、その人が返すまで残す
  let { objections, exchanges } = memory;
  const address = (to: PlayerId, item: Omit<Addressed, 'from'>) => {
    threads.push({ to, at, item: { from: speaker, ...item, ...(setId !== undefined ? { setId } : {}) } });
  };
  for (const f of facts) {
    if (f.kind === 'divine' && f.result === 'black') address(f.target, { kind: 'black' });
    if (f.kind !== 'relation') continue;
    if (f.type === 'question') {
      const topic = setId === 'L-149' ? 'reason' : setId !== undefined ? QUESTION_TOPICS[setId] : undefined;
      address(f.to, { kind: 'question', ...(topic ? { topic } : {}) });
    } else if (f.type === 'suspect') address(f.to, { kind: 'suspect' });
    else if (f.type === 'defend') address(f.to, { kind: 'defend' });
    else if (f.type === 'object') {
      if (setId !== undefined && ASKS_REASON.has(setId)) address(f.to, { kind: 'question', topic: 'reason' });
      // 疑いへの反論には、疑った人が返す（黒を出した人や、黒について聞いただけの人は返さない）
      else if (!u || u.intent.reply?.kind === 'suspect') address(f.to, { kind: 'object' });
      objections = bump(objections, speaker);
    }
  }
  const vouches = new Map(memory.vouches);
  const disowns = new Map(memory.disowns);
  const [who] = u?.line.mentions ?? [];
  if (setId !== undefined && who !== undefined) {
    const fakes = new Set(disowns.get(speaker));
    if (CALLS_SEER_REAL.has(setId)) {
      vouches.set(speaker, who);
      if (fakes.delete(who)) disowns.set(speaker, fakes);
    } else if (CALLS_SEER_FAKE.has(setId)) {
      if (vouches.get(speaker) === who) vouches.delete(speaker);
      disowns.set(speaker, fakes.add(who));
    }
  }
  // 自分に黒を出した占い師は、もう本物と思わない
  for (const f of facts)
    if (f.kind === 'divine' && f.result === 'black' && vouches.get(f.target) === f.by)
      vouches.delete(f.target);
  const accuses = new Map(memory.accuses);
  for (const f of facts)
    if (f.kind === 'relation' && f.type === 'suspect') accuses.set(f.from, f.to);
    else if (f.kind === 'relation' && f.type === 'defend' && accuses.get(f.from) === f.to)
      accuses.delete(f.from);
  // 反論を聞いて引っこめた
  if (setId === 'L-169' && u?.to !== undefined && accuses.get(speaker) === u.to) accuses.delete(speaker);
  const asked = setId === 'L-279' && u?.to !== undefined ? bump(flow.asked, u.to) : flow.asked;
  if (cue.to !== undefined) exchanges = bump(exchanges, pairOf(speaker, cue.to));

  const total = memory.total + 1;
  const used = new Map(memory.used);
  const said = new Set(memory.said);
  if (u) {
    used.set(u.line.setId, total).set(`${speaker}|${u.line.setId}`, total);
    said.add(saidKey(u.line.setId, u.line.mentions));
  }
  const { open: before, ...rest } = memory;
  const open = cue.asks
    ? { by: speaker, asks: cue.asks, answers: 0 }
    : before && u?.intent.category === before.asks
      ? { ...before, answers: before.answers + 1 }
      : heard.opener
        ? undefined
        : before;
  return {
    ...rest,
    talks: at,
    lastTalk: flow.lastTalk,
    pending: flow.pending,
    asked,
    categories: u ? bump(memory.categories, u.intent.category) : memory.categories,
    total,
    cue,
    since: heard.opener || !u ? 0 : memory.since + 1,
    threads,
    ...(open ? { open } : {}),
    said,
    used,
    objections,
    vouches,
    disowns,
    accuses,
    opined: givesOpinion(heard) ? new Set(memory.opined).add(speaker) : memory.opined,
    exchanges,
  };
}

// ---- 次に話す人 ----

export interface TalkInput {
  readonly board: Board;
  readonly regulation: Regulation;
  /** 生きている CPU。 */
  readonly cpus: readonly CpuSeat[];
  /** その日の何ラウンド目か（1から）。 */
  readonly round: number;
  readonly lastRound?: boolean;
  readonly memory: TalkMemory;
  readonly events?: SituationEvents;
  readonly ballots?: readonly Ballot[];
  readonly you?: PlayerId;
  readonly sets: readonly CpuLineSet[];
  readonly view: ViewOptions;
  readonly difficulty?: Difficulty;
  /** 話す人を選ぶ乱数。 */
  readonly rng: Rng;
  /** CPU ごとの乱数（何を言うか・どの文にするか）。 */
  readonly rngOf: (cpu: PlayerId) => Rng;
  readonly nameOf: (p: PlayerId) => string;
  /** 内訳の列挙表（同じ前提なら使い回す）。 */
  readonly table?: EnumerationTable;
}

export interface TurnResult {
  /** 話した人の発言。だれも話すことがなければなし。 */
  readonly utterance?: CpuUtterance;
  /** 自分から出した話題か。 */
  readonly opener: boolean;
  /** 必ず話すはずが、文にできなかった意図（自動対戦で数える）。 */
  readonly failures: readonly CpuIntent[];
}

/** 話したさの基準（向けられたこと）。 */
const REPLY_URGENCY: Readonly<Record<Addressed['kind'], number>> = {
  question: 10,
  black: 10,
  suspect: 6,
  object: 3,
  defend: 4,
};
/** きょう何度も言い返した人は、だんだん相手にしなくなる。 */
const OBJECTION_FADE = [1, 0.7, 0.4, 0.15] as const;
/** これだけ発言が進んだら、流れたことにする（質問と黒には、遅れても返す）。 */
const THREAD_LIFE: Readonly<Record<Addressed['kind'], number>> = {
  question: Infinity,
  black: Infinity,
  suspect: 5,
  object: 2,
  defend: 1,
};

export function threadUrgency(memory: TalkMemory, t: Thread, temper: Temperament): number {
  const { kind, from } = t.item;
  const firm = kind === 'question' || kind === 'black';
  if (memory.talks - t.at > THREAD_LIFE[kind]) return 0;
  const n = memory.objections.get(t.to) ?? 0;
  const fade = kind === 'suspect' ? OBJECTION_FADE[Math.min(n, 3)]! : 1;
  const tired = !firm && (memory.exchanges.get(pairOf(t.to, from)) ?? 0) >= temper.exchanges ? 0.2 : 1;
  const retort = kind === 'suspect' || kind === 'object' ? temper.retort : 1;
  // 「考えは変えない」が続くとくどいので、少し間を空ける
  const held = memory.used.get('L-170');
  const recent = held !== undefined && memory.total - held < 6;
  // 同じ人が前にも「変えない」と言っていれば、また言うのは控えめにする
  const again = kind !== 'object' ? 1 : recent ? 0.3 : memory.used.has(`${t.to}|L-170`) ? 0.5 : 1;
  return REPLY_URGENCY[kind] * fade * tired * again * retort;
}

type Purpose = 'reply' | 'due' | 'morning' | 'open' | 'reaction' | 'opener';

interface Proposal {
  readonly cpu: CpuSeat;
  readonly purpose: Purpose;
  readonly score: number;
  readonly make: (ctx: PolicyContext) => CpuIntent | undefined;
}

/** 見立ては重いので、使うときに1回だけ作る。 */
function lazyView(cpu: CpuSeat, make: () => CpuView): CpuView {
  let view: CpuView | undefined;
  const get = () => (view ??= make());
  return {
    self: cpu.id,
    knowledge: cpu.knowledge,
    get truth() {
      return get().truth;
    },
    get cover() {
      return get().cover;
    },
    get vouched() {
      return get().vouched;
    },
    get vouchedWhites() {
      return get().vouchedWhites;
    },
  };
}

function contexts(
  input: Pick<TalkInput, 'board' | 'regulation' | 'memory' | 'view' | 'difficulty' | 'rngOf' | 'table'>,
): (cpu: CpuSeat) => PolicyContext {
  let table = input.table;
  const made = new Map<PlayerId, PolicyContext>();
  return (cpu) => {
    let ctx = made.get(cpu.id);
    if (!ctx) {
      const difficulty = cpu.difficulty ?? input.difficulty;
      const vouched = input.memory.vouches.get(cpu.id);
      const accused = input.memory.accuses.get(cpu.id);
      const disowned = input.memory.disowns.get(cpu.id);
      ctx = {
        board: input.board,
        regulation: input.regulation,
        view: lazyView(cpu, () =>
          cpuView(
            input.board,
            input.regulation,
            cpu.knowledge,
            {
              ...input.view,
              ...(difficulty ? { difficulty } : {}),
              ...(vouched ? { vouched } : {}),
              ...(accused ? { accused } : {}),
              ...(disowned ? { disowned } : {}),
            },
            (table ??= buildTable(premisesOf(input.board), input.regulation)),
          ),
        ),
        personality: cpu.params,
        temperament: temperamentOf(cpu.personality, cpu.subtitle),
        rng: input.rngOf(cpu.id),
        ...(difficulty ? { difficulty } : {}),
      };
      made.set(cpu.id, ctx);
    }
    return ctx;
  };
}

/** ほかの人と同じ言い回しでよいカテゴリ。 */
const PLAIN: ReadonlySet<CpuIntent['category']> = new Set(['roleCo', 'resultReport', 'voteDeclare']);

/** 意図を文にする。使える文がなければ undefined。 */
function speak(
  input: Pick<TalkInput, 'board' | 'regulation' | 'memory' | 'events' | 'you' | 'sets' | 'nameOf'> &
    Partial<Pick<TalkInput, 'round'>>,
  cpu: CpuSeat,
  ctx: PolicyContext,
  intent: CpuIntent,
  purpose: Purpose,
): CpuUtterance | undefined {
  const { board, memory, sets } = input;
  let candidates = situationCandidates(
    {
      board,
      view: ctx.view,
      intent,
      events: {
        ...input.events,
        conversation: memory,
        ...(input.round !== undefined ? { round: input.round } : {}),
        wolves: input.regulation.roles.werewolf,
      },
      ...(input.you !== undefined ? { you: input.you } : {}),
      ...(memory.cue ? { cue: memory.cue } : {}),
    },
    sets,
  );
  if (intent.prefer) candidates = candidates.filter((c) => intent.prefer!.includes(c.set.id));
  if (intent.avoid) candidates = candidates.filter((c) => !intent.avoid!.includes(c.set.id));
  const ago = (key: string) => {
    const at = memory.used.get(key);
    return at === undefined ? undefined : memory.total - at;
  };
  const mine = (id: string) => (ago(`${cpu.id}|${id}`) ?? Infinity) < memory.talks;
  if (intent.spare !== undefined) candidates = candidates.filter((c) => !mine(c.set.id));
  if (candidates.length === 0 && intent.force !== undefined) {
    const id = intent.spare !== undefined && mine(intent.force) ? intent.spare : intent.force;
    const set = sets.find((s) => s.id === id);
    if (set) candidates = [{ set, match: { strength: 0.3 }, fallback: true }];
  }
  // 必ず返すことと投票宣言のほかは、きょう自分が使った言い回しと、もう出た文を繰り返さない
  const free = !intent.mustSpeak && intent.category !== 'voteDeclare';
  // CO・結果・投票宣言は、ほかの人と同じ形でよい。話題の決まった質問への答えは、言い回しの重なりより、かみ合うことを優先する
  const plain = PLAIN.has(intent.category);
  const weight = intent.topic !== undefined ? 0.3 : 1;
  const line = chooseLine({
    intent,
    candidates,
    personality: cpu.personality,
    gender: cpu.gender,
    rng: ctx.rng,
    nameOf: input.nameOf,
    tastes: temperOf(ctx).tastes,
    penaltyOf: (id) =>
      weight *
      Math.max(
        recencyPenalty(ago(`${cpu.id}|${id}`), OWN_PENALTY),
        plain ? 0 : recencyPenalty(ago(id), OTHERS_PENALTY),
      ),
    ...(free
      ? {
          skip: (id, mentions) => mine(id) || (purpose !== 'reply' && memory.said.has(saidKey(id, mentions))),
        }
      : {}),
  });
  if (!line) return undefined;
  const set = sets.find((s) => s.id === line.setId)!;
  const to = addresseeOf(intent, set, line);
  return {
    speaker: cpu.id,
    ...(to !== undefined && to !== cpu.id ? { to } : {}),
    intent,
    line,
    facts: factsOfLine(board.day, intent, set, line, cpu.knowledge.role ?? 'villager'),
  };
}

const simple = (self: PlayerId, category: CpuIntent['category']): CpuIntent => ({
  self,
  mustSpeak: false,
  category,
  utterance: 'chat',
});

/** 各 CPU が、いま話したいこと（強さつき）。 */
function proposalsOf(input: TalkInput): Proposal[] {
  const { board, memory, you } = input;
  const cue = memory.cue;
  const out: Proposal[] = [];
  const openInput = {
    round: input.round,
    ...(input.lastRound ? { lastRound: true } : {}),
    ...(input.ballots ? { ballots: input.ballots } : {}),
    ...(you !== undefined ? { you } : {}),
    ...(input.events?.powerPlay ? { powerPlay: true } : {}),
    conversation: memory,
  };
  for (const cpu of input.cpus) {
    const id = cpu.id;
    const temper = temperamentOf(cpu.personality, cpu.subtitle);
    const add = (purpose: Purpose, score: number, make: Proposal['make']) => {
      if (score > 0) out.push({ cpu, purpose, score, make });
    };
    const last = cue?.speaker === id;
    const silent = memory.talks - (memory.lastTalk.get(id) ?? 0);
    // 話したばかりの人は少し控える
    const rested = silent <= 2 && memory.lastTalk.has(id) ? 0.5 : 1;

    for (const t of memory.threads)
      if (t.to === id && isAlive(board, t.item.from))
        add('reply', threadUrgency(memory, t, temper), (ctx) => replyIntent(ctx, t.item, you));

    // CO と結果報告。朝のあいさつのあと、順に名乗る
    add('due', 8, (ctx) =>
      dueIntent(ctx, {
        ...(cpu.fakeAs !== undefined ? { fakeAs: cpu.fakeAs } : {}),
        ...(cpu.waits ? { waits: true } : {}),
        round: input.round,
        ...(input.ballots ? { ballots: input.ballots } : {}),
      }),
    );
    if (last) continue;

    if (memory.talks === 0) add('morning', 9, () => simple(id, 'morningReaction'));
    else if (memory.talks === 1 && cue?.setId !== undefined && cue.act === 'chat')
      add('morning', 2.5, () => simple(id, 'morningReaction'));

    const open = memory.open;
    if (open && open.by !== id && open.answers < 2 && !input.lastRound)
      add('open', open.answers === 0 ? 5 : 2, (ctx) => ({
        ...simple(id, open.asks),
        utterance: open.asks as UtteranceCategory,
        ...(open.asks === 'suspect' ? { target: openSuspect(ctx) } : {}),
      }));

    if (cue)
      add(
        'reaction',
        reactionWeight(cue, id, you) * reactFactor(temper, cue.act) * 0.6 ** memory.since * rested,
        (ctx) =>
          reactionIntent(ctx, cue, {
            ...(you !== undefined ? { you } : {}),
            ballots: input.ballots ?? [],
            askedCount: (p) => memory.asked.get(p) ?? 0,
          }),
      );

    // 自分から話を出す。よく話す性格ほど、また黙っている時間が長いほど出しやすい
    add(
      'opener',
      input.lastRound ? 5 : (1.5 * cpu.params.speakProbability + Math.min(1, 0.1 * silent)) * rested,
      (ctx) => openIntent(ctx, openInput),
    );
  }
  return out;
}

/** 「最後の人狼は誰だと思うか」への答え（見立てでいちばん怪しい人）。 */
function openSuspect(ctx: PolicyContext): PlayerId {
  const mates = new Set(ctx.view.knowledge.wolfMates ?? []);
  const wolf = (ctx.view.knowledge.role === 'werewolf' ? ctx.view.cover : ctx.view.truth).result.wolf;
  return ctx.board.players
    .filter((p) => p !== ctx.view.self && !mates.has(p) && isAlive(ctx.board, p))
    .reduce((a, b) => ((wolf[b] ?? 0) > (wolf[a] ?? 0) ? b : a));
}

/** 次の1発言。いまの盤面と直前の発言を聞いて、いちばん話したい CPU が話す。 */
export function nextTurn(input: TalkInput): TurnResult {
  const ctxOf = contexts(input);
  const failures: CpuIntent[] = [];
  // 少し揺らして、いつも同じ人が先に話さないようにする
  const ranked = proposalsOf(input)
    .map((p) => ({ ...p, score: p.score * (0.7 + 0.6 * input.rng.float()) }))
    .sort((a, b) => b.score - a.score);
  // 文にならなければ次に話したい人へ。話題は選び直すと変わるので、1周してもだめならもう1周だけ試す
  for (const p of [...ranked, ...ranked.filter((x) => x.purpose === 'opener')]) {
    const ctx = ctxOf(p.cpu);
    const intent = p.make(ctx);
    if (!intent) continue;
    const tries = [intent];
    // 初級の人狼は、返事と投票宣言のほかは、わざと矛盾したことを言う
    if ((p.purpose === 'opener' || p.purpose === 'reaction') && intent.category !== 'voteDeclare') {
      const { blunderRate } = profileOf(ctx.difficulty);
      const slip = blunder(intent, input.board, p.cpu.knowledge, ctx.rng, blunderRate);
      if (slip !== intent) tries.unshift(slip);
    }
    for (const i of tries) {
      const utterance = speak(input, p.cpu, ctx, i, p.purpose);
      if (utterance) return { utterance, opener: p.purpose === 'opener' || p.purpose === 'due', failures };
    }
    if (intent.mustSpeak) failures.push(intent);
  }
  return { opener: false, failures };
}

export interface ReplyInput extends Omit<TalkInput, 'round' | 'lastRound' | 'rng' | 'ballots'> {
  /** 質問したあなた。 */
  readonly you: PlayerId;
  /** 質問された CPU（1人か、みんな）。席順に答える。 */
  readonly to: readonly PlayerId[];
  /** 質問の話題（分からなければなし）。 */
  readonly topic?: QuestionTopic;
}

/** あなたの質問への受け答え（UX-08）。質問された CPU がすぐ答える。ほかの人の反応は、続く発言で起きる。 */
export function runReply(input: ReplyInput): CpuUtterance[] {
  const ctxOf = contexts(input);
  return input.cpus
    .filter((c) => input.to.includes(c.id))
    .flatMap((cpu) => {
      const ctx = ctxOf(cpu);
      const intent = replyIntent(
        ctx,
        { from: input.you, kind: 'question', ...(input.topic ? { topic: input.topic } : {}) },
        input.you,
      );
      return speak(input, cpu, ctx, intent, 'reply') ?? [];
    });
}
