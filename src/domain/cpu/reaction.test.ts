import { describe, expect, it } from 'vitest';
import { P } from '../test-support/builders';
import { talkInput } from '../test-support/talk';
import type { Fact, PlayerId, RelationType } from '../types';
import type { PolicyContext } from './policy';
import { reactionIntent, reactionWeight } from './reaction';
import type { Cue } from './situations';
import { cpuView } from './view';

const { A, B, C, D, E, G, H, I } = P;
const rel = (from: PlayerId, to: PlayerId, type: RelationType): Fact => ({
  kind: 'relation',
  day: 1,
  from,
  to,
  type,
});
const co = (by: PlayerId): Fact => ({ kind: 'co', day: 1, by, role: 'seer' });
/** B だけが占い師に出て、E に黒・C に白（E は疑わしく、C は信じられる）。 */
const known: Fact[] = [
  { kind: 'phase', day: 1, phase: 'day' },
  co(B),
  { kind: 'divine', day: 1, by: B, target: E, result: 'black' },
  { kind: 'divine', day: 1, by: B, target: C, result: 'white' },
];

function react(self: PlayerId, cue: Cue, facts: readonly Fact[] = [], asked = 0) {
  const input = talkInput([...known, ...facts]);
  const seat = input.cpus.find((c) => c.id === self)!;
  const ctx: PolicyContext = {
    board: input.board,
    regulation: input.regulation,
    view: cpuView(input.board, input.regulation, seat.knowledge, input.view),
    personality: { ...seat.params, suspicionThreshold: 0.5 },
    rng: input.rngOf(self),
  };
  return reactionIntent(ctx, cue, { you: A, ballots: [], askedCount: () => asked });
}

describe('反応したさ', () => {
  it('あなたの発言には強く反応し、質問と、自分の発言・自分への疑いには反応しない', () => {
    const suspect: Cue = { speaker: D, act: 'suspect', about: E };
    expect(reactionWeight(suspect, H, A)).toBe(4);
    expect(reactionWeight({ ...suspect, speaker: A }, H, A)).toBe(5);
    expect(reactionWeight({ speaker: A, act: 'question', to: D }, H, A)).toBe(0);
    expect(reactionWeight(suspect, D, A)).toBe(0);
    expect(reactionWeight(suspect, E, A)).toBe(0);
    expect(reactionWeight({ speaker: D, act: 'chat' }, H, A)).toBe(0);
  });
});

describe('CPU の発言への反応', () => {
  const suspect = (about: PlayerId, setId?: string): Cue => ({
    speaker: D,
    act: 'suspect',
    about,
    ...(setId ? { setId } : {}),
  });
  it('疑いには、同じ見立てなら乗り、信じている人なら庇い、理由が分からなければ聞く', () => {
    expect(react(H, suspect(E))).toMatchObject({ category: 'agree', target: D, target2: E, force: 'L-101' });
    expect(react(H, suspect(E), [rel(H, E, 'suspect')])).toMatchObject({ category: 'agree', force: 'L-100' });
    expect(react(H, suspect(C))).toMatchObject({ category: 'defend', target: C });
    const vague = suspect(C, 'L-047');
    expect(react(H, vague, [rel(H, C, 'defend')])).toMatchObject({ category: 'question', target: D });
    expect(react(H, vague, [rel(H, C, 'defend')], 2)).toBeUndefined();
  });
  it('庇いには、疑っていれば言い返し、信じていれば乗る', () => {
    const defend = (about: PlayerId): Cue => ({ speaker: D, act: 'defend', about });
    expect(react(H, defend(E))).toMatchObject({ category: 'suspect', target: E });
    expect(react(H, defend(E), [rel(H, E, 'suspect')])).toMatchObject({ category: 'question', target: D });
    expect(react(H, defend(C))).toMatchObject({ category: 'agree', target: D });
  });
  it('反論と答えは、話した人への見方で受ける', () => {
    expect(react(H, { speaker: E, act: 'object', to: D })).toMatchObject({ category: 'suspect', target: E });
    expect(react(H, { speaker: C, act: 'object', to: D })).toMatchObject({ category: 'defend', target: C });
    expect(react(H, { speaker: C, act: 'answer', about: E })).toMatchObject({
      category: 'agree',
      target: C,
      target2: E,
    });
    expect(react(H, { speaker: C, act: 'answer' })).toMatchObject({ category: 'chat', prefer: ['L-246'] });
  });
  it('投票宣言には、自分も同じ人に入れるつもりなら乗る', () => {
    const vote = (about: PlayerId): Cue => ({ speaker: D, act: 'voteDeclare', about });
    expect(react(H, vote(E))).toMatchObject({ category: 'agree', target2: E, force: 'L-103' });
    expect(react(H, vote(C))).toBeUndefined();
    const declared: Fact = { kind: 'voteDeclare', day: 1, by: H, target: E };
    expect(react(H, vote(E), [declared])).toBeUndefined();
  });
  it('占いの結果には、対抗がいれば真偽を考え、黒なら疑い、ほかは受け止める', () => {
    const report: Cue = { speaker: B, act: 'divineReport', about: E, color: 'black' };
    expect(react(H, report)).toMatchObject({ category: 'suspect', target: E });
    expect(react(H, report, [co(G)])).toMatchObject({ category: 'truthAnalysis' });
    expect(react(H, { ...report, about: C, color: 'white' })).toMatchObject({ category: 'chat' });
  });
  it('進め方・まとめ・真偽・ライン・保留にも、合った返しをする', () => {
    const by = (act: Cue['act'], about?: PlayerId): Cue => ({
      speaker: D,
      act,
      ...(about ? { about } : {}),
    });
    expect(react(H, by('proposeProgress'))?.force).toBe('L-102');
    expect(react(H, by('summarize'))?.force).toBe('L-106');
    expect(react(H, by('truthAnalysis', B))?.prefer).toEqual(['L-104']);
    expect(react(H, by('truthAnalysis'))).toBeUndefined();
    expect(react(H, by('lineAnalysis'))?.force).toBe('L-105');
    expect(react(H, by('hold'))?.force).toBe('L-253');
    expect(react(H, by('requestTarget', E))?.force).toBe('L-108');
    expect(react(H, by('requestTarget', C))).toBeUndefined();
  });
  it('死んだ人の発言には反応しない', () => {
    expect(react(H, suspect(E), [{ kind: 'execute', day: 1, target: D }])).toBeUndefined();
  });
});

describe('あなたの発言への反応', () => {
  const you = (act: Cue['act'], about?: PlayerId): Cue => ({
    speaker: A,
    act,
    ...(about ? { about } : {}),
  });
  it('何を言ったかに合う反応をする', () => {
    expect(react(H, you('co'))?.prefer).toEqual(['L-283']);
    expect(react(H, you('divineReport', I))?.prefer).toEqual(['L-287']);
    expect(react(H, you('suspect', E))?.prefer).toEqual(['L-281', 'L-284']);
    expect(react(H, you('suspect', C))?.prefer).toEqual(['L-282']);
    expect(react(H, you('defend', H))?.prefer).toEqual(['L-289']);
    expect(react(H, you('defend', E))?.prefer).toEqual(['L-282']);
    expect(react(H, you('defend', C))?.prefer).toEqual(['L-107']);
    expect(react(H, you('voteDeclare', E))?.force).toBe('L-103');
    expect(react(H, you('chat'))?.prefer).toEqual(['L-278']);
  });
});
