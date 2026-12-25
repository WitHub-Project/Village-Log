import { describe, expect, it } from 'vitest';
import characters from '../../../content/characters.v1.json';
import type { CharactersContent, CpuLineCategory } from '../content';
import { P } from '../test-support/builders';
import { talkInput } from '../test-support/talk';
import { testRng } from '../test-support/rng';
import { specPersonality } from '../test-support/rules';
import type { Fact, Personality } from '../types';
import { concedes, openIntent } from './intent';
import type { PolicyContext } from './policy';
import { reactionIntent } from './reaction';
import { knowsSubtitle, reactFactor, temperamentOf } from './temperament';
import { cpuView } from './view';

const { A, B, C, D, E, H, I } = P;
/** B だけが占い師に出て、E に黒・C に白を出した2日目。 */
const facts: Fact[] = [
  { kind: 'phase', day: 2, phase: 'day' },
  { kind: 'co', day: 1, by: B, role: 'seer' },
  { kind: 'divine', day: 1, by: B, target: E, result: 'black' },
  { kind: 'divine', day: 1, by: B, target: C, result: 'white' },
];

/** 同じ村人 H を、性格だけ変えて見る。 */
function as(personality: Personality, subtitle?: string, more: readonly Fact[] = []) {
  const input = talkInput([...facts, ...more]);
  const seat = input.cpus.find((c) => c.id === H)!;
  const view = cpuView(input.board, input.regulation, seat.knowledge, input.view);
  return (seed: number): PolicyContext => ({
    board: input.board,
    regulation: input.regulation,
    view,
    personality: specPersonality(personality),
    temperament: temperamentOf(personality, subtitle),
    rng: testRng(seed),
  });
}

describe('性格ごとの話し方（CPU-18）', () => {
  it('配信データのキャラの副題は、どれも話し方の違いが決まっている', () => {
    for (const c of (characters as CharactersContent).characters)
      expect(knowsSubtitle(c.subtitle)).toBe(true);
    expect(knowsSubtitle('toString')).toBe(false);
    expect(temperamentOf('calm', 'しらない')).toEqual(temperamentOf('calm'));
  });
  it('同じ性格でも、副題で少し違う。性格の倍率に掛け合わせる', () => {
    const [ren, gaku] = [temperamentOf('bold', 'Aggressive'), temperamentOf('bold', 'Bold')];
    expect(ren.topics.suspect!).toBeGreaterThan(gaku.topics.suspect!);
    expect(gaku.topics.proposeProgress!).toBeGreaterThan(ren.topics.proposeProgress!);
    expect(reactFactor(temperamentOf('calm', 'Mild'), 'summarize')).toBeGreaterThan(
      reactFactor(temperamentOf('calm', 'Gentle'), 'summarize'),
    );
    expect(reactFactor(temperamentOf('chatty'), 'suspect')).toBe(temperamentOf('chatty').react);
  });
  it('自分から出す話題: 強気は疑いと進め方、慎重は質問と整理が、ほかの性格より多い', () => {
    const share = (p: Personality, ...of: CpuLineCategory[]) => {
      const at = as(p);
      let n = 0;
      for (let s = 0; s < 400; s++) if (of.includes(openIntent(at(s), { round: 2 })!.category)) n++;
      return n / 400;
    };
    const all: Personality[] = ['calm', 'bold', 'careful', 'chatty'];
    const most = (...of: CpuLineCategory[]) =>
      all.map((p) => [share(p, ...of), p] as const).sort((a, b) => b[0] - a[0])[0]![1];
    expect(most('suspect')).toBe('bold');
    expect(most('proposeProgress', 'requestTarget')).toBe('bold');
    expect(most('summarize', 'lineAnalysis', 'breakdownAnalysis')).toBe('careful');
    expect(most('chat')).toBe('chatty');
    expect(share('careful', 'question')).toBeGreaterThan(share('bold', 'question'));
    expect(share('bold', 'hold', 'chat')).toBeLessThan(share('calm', 'hold', 'chat'));
  });
  it('理由を言わない疑いには、慎重は乗る前に理由を聞き、強気は乗ることが多い', () => {
    const asks = (p: Personality) => {
      const at = as(p);
      let n = 0;
      for (let s = 0; s < 200; s++) {
        const i = reactionIntent(
          at(s),
          { speaker: D, act: 'suspect', about: E, setId: 'L-063' },
          { you: A, ballots: [], askedCount: () => 0 },
        );
        if (i?.category === 'question') n++;
        else expect(i).toMatchObject({ category: 'agree', force: 'L-101' });
      }
      return n / 200;
    };
    expect(asks('careful')).toBeGreaterThan(0.8);
    expect(asks('bold')).toBeLessThan(0.45);
  });
  it('決めかねているとき、穏やかは受け止めることがあり、強気は何も言わない', () => {
    const nods = (p: Personality, subtitle?: string) => {
      const at = as(p, subtitle);
      let n = 0;
      for (let s = 0; s < 200; s++) {
        const c = at(s);
        // I を疑いも信じもしない見立てにする
        const personality = { ...c.personality, suspicionThreshold: 0.99 };
        const truth = {
          ...c.view.truth,
          result: { ...c.view.truth.result, wolf: { ...c.view.truth.result.wolf, [I]: 0.3 } },
        };
        const i = reactionIntent(
          { ...c, personality, view: { ...c.view, truth } },
          { speaker: D, act: 'suspect', about: I, setId: 'L-057' },
          { you: A, ballots: [], askedCount: () => 0 },
        );
        if (i) {
          expect(i).toMatchObject({ category: 'agree', target: D, force: 'L-105' });
          n++;
        }
      }
      return n / 200;
    };
    expect(nods('calm')).toBeGreaterThan(0.2);
    expect(nods('calm', 'Mild')).toBeGreaterThan(nods('calm'));
    expect(nods('bold')).toBe(0);
  });
  it('反論を受け入れるのは意見の変えやすい性格。いちばん怪しい人と、自分が黒を出した人には引かない', () => {
    const wolf = (p: Personality, w: number, facts: readonly Fact[] = []) => {
      const c = as(p, undefined, facts)(1);
      const { suspicionThreshold } = c.personality;
      const truth = {
        ...c.view.truth,
        result: {
          ...c.view.truth.result,
          wolf: { ...c.view.truth.result.wolf, [I]: suspicionThreshold + w, [E]: 0.95 },
        },
      };
      return { ...c, view: { ...c.view, truth } };
    };
    expect(concedes(wolf('calm', 0.05), I)).toBe(true);
    expect(concedes(wolf('chatty', 0.05), I)).toBe(true);
    expect(concedes(wolf('bold', 0.05), I)).toBe(false);
    expect(concedes(wolf('chatty', 0.05), E)).toBe(false);
    expect(concedes(wolf('bold', -0.2), I)).toBe(true);
    const mine: Fact = { kind: 'divine', day: 2, by: H, target: I, result: 'black' };
    expect(concedes(wolf('chatty', -0.3, [mine]), I)).toBe(false);
  });
});
