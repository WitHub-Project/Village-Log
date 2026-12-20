import { buildTable } from '../inference/enumerate';
import { premisesOf } from '../inference/premises';
import type { Board } from '../board';
import type { CpuLineSet, Difficulty, PersonalityParams, UtteranceCategory } from '../content';
import type { Rng } from '../gm/rng';
import type { Ballot } from '../rules/progress';
import {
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
import { blunder, profileOf } from './difficulty';
import { decideIntent, orderIntents, type Addressed, type CpuIntent } from './intent';
import { chooseLine, type ChosenLine } from './lines';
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

/** 1ラウンド分の CPU の発言を組み立てる（盤面はラウンドの始めのもので判断する）。 */
export function runRound(input: RoundInput): RoundResult {
  const { board, regulation } = input;
  const table = buildTable(premisesOf(board), regulation);
  const views: Record<PlayerId, CpuView> = {};
  const intents: CpuIntent[] = [];
  const seatOf = new Map(input.cpus.map((c) => [c.id, c]));
  for (const cpu of input.cpus) {
    const view = cpuView(
      board,
      regulation,
      cpu.knowledge,
      { ...input.view, ...(input.difficulty ? { difficulty: input.difficulty } : {}) },
      table,
    );
    views[cpu.id] = view;
    const addressed = input.addressed?.get(cpu.id) ?? [];
    intents.push(
      decideIntent(
        {
          board,
          regulation,
          view,
          personality: cpu.params,
          rng: input.rngOf(cpu.id),
          ...(input.difficulty ? { difficulty: input.difficulty } : {}),
        },
        {
          round: input.round,
          ...(input.lastRound ? { lastRound: true } : {}),
          addressed,
          ...(cpu.fakeAs !== undefined ? { fakeAs: cpu.fakeAs } : {}),
          ...(input.ballots ? { ballots: input.ballots } : {}),
          ...(input.you !== undefined ? { you: input.you } : {}),
          ...(input.events?.powerPlay ? { powerPlay: true } : {}),
        },
      ),
    );
  }

  const utterances: CpuUtterance[] = [];
  const failures: CpuIntent[] = [];
  const recent = new Map<PlayerId, Map<string, number>>();
  for (const cpu of input.cpus) {
    const before = input.recentSets?.get(cpu.id) ?? new Map<string, number>();
    recent.set(cpu.id, new Map([...before].map(([id, n]) => [id, n + 1])));
  }
  const nextAddressed = new Map<PlayerId, Addressed[]>();
  for (const [p, list] of input.addressed ?? []) nextAddressed.set(p, [...list]);

  // 初級の人狼は、ときどきわざと矛盾したことを言う
  const blunderRate = profileOf(input.difficulty).blunderRate;
  const adjusted = intents.map((i) =>
    blunder(i, board, seatOf.get(i.self)!.knowledge, input.rngOf(i.self), blunderRate),
  );
  for (const intent of orderIntents(adjusted, input.seats)) {
    const cpu = seatOf.get(intent.self)!;
    const view = views[intent.self]!;
    const candidates = situationCandidates(
      {
        board,
        view,
        intent,
        events: input.events ?? {},
        ...(input.you !== undefined ? { you: input.you } : {}),
      },
      input.sets,
    );
    const line = chooseLine({
      intent,
      candidates,
      personality: cpu.personality,
      gender: cpu.gender,
      recentSets: recent.get(cpu.id)!,
      rng: input.rngOf(cpu.id),
      nameOf: input.nameOf,
    });
    if (!line) {
      if (intent.mustSpeak) failures.push(intent);
      continue;
    }
    const set = input.sets.find((s) => s.id === line.setId)!;
    const facts = factsOfLine(board.day, intent, set, line, cpu.knowledge.role ?? 'villager');
    utterances.push({ speaker: cpu.id, intent, line, facts });
    recent.get(cpu.id)!.set(line.setId, 0);
    // 答えた名指しは消す
    if ((intent.category === 'answer' || intent.category === 'object') && intent.target !== undefined) {
      const rest = (nextAddressed.get(cpu.id) ?? []).filter((a) => a.from !== intent.target);
      if (rest.length) nextAddressed.set(cpu.id, rest);
      else nextAddressed.delete(cpu.id);
    }
    // 名指しされた CPU は次のラウンドで答える
    for (const f of facts)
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
  return { utterances, failures, addressed: nextAddressed, recentSets: recent, views };
}
