import { activeCos, isAlive } from '../board';
import type { CpuLineCategory } from '../content';
import { chance } from '../gm/rng';
import type { Ballot } from '../rules/progress';
import type { PlayerId } from '../types';
import { utteranceCategoryOf } from '../utterance/categories';
import { hasGrounds, reportedBy, type CpuIntent } from './intent';
import { chooseVote, coversMate, temperOf, type PolicyContext } from './policy';
import type { Cue } from './situations';

/**
 * 直前の発言への、ほかの人の反応（UX-15・ADR 0025）。自分に向けられたことへの返事は intent.ts の replyIntent。
 * 同じ見立てなら乗り、違えば庇うか言い返し、理由が分からなければ聞く。言うことがなければ反応しない。
 */

/** 発言の種類ごとの、反応したさ（見立てを使わない目安。実際に言うことがあるかは reactionIntent が決める）。 */
const WEIGHTS: Partial<Record<Cue['act'], number>> = {
  suspect: 4,
  defend: 3,
  object: 2.5,
  answer: 2.5,
  voteDeclare: 2.5,
  divineReport: 3.5,
  mediumReport: 3.5,
  co: 2.5,
  proposeProgress: 2.5,
  requestTarget: 2,
  truthAnalysis: 2.5,
  summarize: 1.5,
  lineAnalysis: 1.5,
  breakdownAnalysis: 1.2,
  hold: 0.6,
};
/** あなたの発言には、だれかが必ずと言ってよいほど反応する。 */
const YOUR_WEIGHT = 5;

export function reactionWeight(cue: Cue, self: PlayerId, you: PlayerId | undefined): number {
  if (cue.speaker === self) return 0;
  if (cue.speaker === you) return cue.act === 'question' ? 0 : YOUR_WEIGHT;
  // 名指しされた本人は、反応でなく返事をする
  if (cue.about === self && (cue.act === 'suspect' || cue.act === 'defend')) return 0;
  return WEIGHTS[cue.act] ?? 0;
}

/** 理由を言わない疑い（「なぜ」と聞きたくなる）。 */
const VAGUE: ReadonlySet<string> = new Set(['L-047', 'L-048', 'L-063', 'L-077', 'L-078', 'L-101']);

export interface ReactionInput {
  readonly you?: PlayerId;
  readonly ballots: readonly Ballot[];
  /** きょう、その人にもう質問した数。 */
  readonly askedCount: (p: PlayerId) => number;
}

export function reactionIntent(ctx: PolicyContext, cue: Cue, input: ReactionInput): CpuIntent | undefined {
  const { board } = ctx;
  const self = ctx.view.self;
  const speaker = cue.speaker;
  if (!isAlive(board, speaker)) return undefined;
  const make = (category: CpuLineCategory, extra: Partial<CpuIntent> = {}): CpuIntent => ({
    self,
    mustSpeak: false,
    category,
    utterance: utteranceCategoryOf(category, ''),
    ...extra,
  });
  const only = (category: CpuLineCategory, id: string, extra: Partial<CpuIntent> = {}) =>
    make(category, { prefer: [id], force: id, ...extra });

  const mates = new Set(ctx.view.knowledge.wolfMates ?? []);
  const temper = temperOf(ctx);
  const seen = ctx.view.knowledge.role === 'werewolf' ? ctx.view.cover : ctx.view.truth;
  const wolf = (p: PlayerId) => seen.result.wolf[p] ?? 0;
  // 自分の言った結果と逆のことは言わない
  const [whites, blacks] = [reportedBy(ctx, 'white'), reportedBy(ctx, 'black')];
  const doubt = (p: PlayerId) => p !== self && !mates.has(p) && !whites.has(p) && hasGrounds(ctx, p);
  const trust = (p: PlayerId) => !blacks.has(p) && (mates.has(p) ? coversMate(ctx, p) : wolf(p) <= 0.2);
  const stated = (type: 'suspect' | 'defend', p: PlayerId) =>
    board.relations.some((r) => r.day === board.day && r.from === self && r.to === p && r.type === type);
  const about = cue.about !== undefined && isAlive(board, cue.about) ? cue.about : undefined;

  /**
   * 疑いを聞いて: 同じ人を疑っていれば乗り、信じていれば庇い、理由が分からなければ聞く。
   * 根拠を確かめたい性格は乗る前に理由を聞き、やわらかい性格は決めかねていても受け止める。
   */
  const onSuspicion = (x: PlayerId): CpuIntent | undefined => {
    const unclear = cue.setId !== undefined && VAGUE.has(cue.setId) && input.askedCount(speaker) < 2;
    const ask = () => make('question', { target: speaker, prefer: ['L-128'] });
    if (unclear && !stated('suspect', x) && chance(ctx.rng, temper.asksReason)) return ask();
    if (doubt(x))
      return stated('suspect', x)
        ? only('agree', 'L-100', { target: speaker })
        : only('agree', 'L-101', { target: speaker, target2: x });
    if (trust(x) && !stated('defend', x) && !stated('suspect', x)) return make('defend', { target: x });
    if (unclear) return ask();
    return chance(ctx.rng, temper.nods) ? only('agree', 'L-105', { target: speaker }) : undefined;
  };
  /** 話した人そのものへの見方。 */
  const onSpeaker = (): CpuIntent | undefined => {
    if (doubt(speaker) && !stated('suspect', speaker)) return make('suspect', { target: speaker });
    if (cue.act === 'object' && trust(speaker) && !stated('defend', speaker) && !stated('suspect', speaker))
      return make('defend', { target: speaker });
    return cue.act === 'answer' ? make('chat', { prefer: ['L-246'] }) : undefined;
  };

  if (speaker === input.you) {
    const react = (...ids: string[]) => make('userReaction', { target: speaker, prefer: ids });
    switch (cue.act) {
      case 'co':
        return react('L-283');
      case 'divineReport':
      case 'mediumReport':
        return react('L-287');
      case 'suspect':
        // 自分も疑っていれば乗る。違う見立てなら、そう言う
        return about === undefined
          ? react('L-278')
          : doubt(about)
            ? react('L-281', 'L-284')
            : trust(about)
              ? react('L-282')
              : react('L-278');
      case 'defend':
        return about === self
          ? react('L-289')
          : about !== undefined && doubt(about)
            ? make('userReaction', { target: speaker, prefer: ['L-282'], force: 'L-282' })
            : make('agree', { target: speaker, prefer: ['L-107'] });
      case 'voteDeclare':
        break;
      default:
        return react('L-278');
    }
  }

  switch (cue.act) {
    case 'suspect':
      return about === undefined ? undefined : onSuspicion(about);
    case 'defend':
      if (about === undefined) return undefined;
      if (doubt(about))
        return stated('suspect', about)
          ? make('question', { target: speaker, prefer: ['L-132'] })
          : make('suspect', { target: about });
      return trust(about) ? only('agree', 'L-100', { target: speaker }) : undefined;
    case 'object':
      return onSpeaker();
    case 'answer':
      return about !== undefined && about !== self && doubt(about) && !stated('suspect', about)
        ? only('agree', 'L-101', { target: speaker, target2: about })
        : onSpeaker();
    case 'voteDeclare': {
      if (about === undefined || about === self) return undefined;
      const declared = board.declarations.some((d) => d.day === board.day && d.by === self);
      if (!declared && chooseVote(ctx, input.ballots) === about)
        return only('agree', 'L-103', { target: speaker, target2: about });
      return undefined;
    }
    case 'divineReport':
    case 'mediumReport':
    case 'co':
      if (activeCos(board, 'seer').filter((c) => c.by !== self).length >= 2) return make('truthAnalysis');
      if (cue.color === 'black' && about !== undefined && about !== self && doubt(about))
        return stated('suspect', about) ? undefined : make('suspect', { target: about });
      return make('chat', { prefer: ['L-245'] });
    case 'proposeProgress':
      return only('agree', 'L-102', { target: speaker });
    case 'summarize':
      return only('agree', 'L-106', { target: speaker });
    case 'requestTarget':
      return about !== undefined &&
        about !== self &&
        !mates.has(about) &&
        wolf(about) >= 0.2 &&
        !activeCos(board, 'seer').some((c) => c.by === self)
        ? only('agree', 'L-108', { target: speaker, target2: about })
        : undefined;
    case 'truthAnalysis':
      return about === undefined ? undefined : make('agree', { target: speaker, prefer: ['L-104'] });
    case 'lineAnalysis':
    case 'breakdownAnalysis':
      return only('agree', 'L-105', { target: speaker });
    case 'hold':
      return make('chat', { prefer: ['L-253'], force: 'L-253' });
    /* c8 ignore next 2 */
    default:
      return undefined;
  }
}
