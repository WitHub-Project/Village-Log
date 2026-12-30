import { describe, expect, it } from 'vitest';
import { applyFact } from '../board/board';
import type { CpuLineCategory, UtteranceCategory } from '../content';
import { boardOf, P } from '../test-support/builders';
import { talkInput, talkSets } from '../test-support/talk';
import { factId, type Fact, type PlayerId, type RelationType } from '../types';
import type { CpuIntent, QuestionTopic } from './intent';
import { temperamentOf } from './temperament';
import {
  cueOf,
  emptyMemory,
  factsOfLine,
  hear,
  nextTurn,
  runReply,
  threadUrgency,
  type CpuUtterance,
  type TalkInput,
  type TalkMemory,
} from './talk';

const day1: Fact[] = [{ kind: 'phase', day: 1, phase: 'day' }];
const seerK = (seer: PlayerId, target: PlayerId) => ({
  [seer]: {
    privateResults: [{ kind: 'divine' as const, day: 1, by: seer, target, result: 'white' as const }],
  },
});
const rel = (from: PlayerId, to: PlayerId, type: RelationType): Fact => ({
  kind: 'relation',
  day: 1,
  from,
  to,
  type,
});

const plain = temperamentOf('careful');

/** 何人分か話を進める（盤面と記憶を新しくしながら）。 */
function talkOn(input: TalkInput, lines: number): { said: CpuUtterance[]; memory: TalkMemory } {
  let { board, memory } = input;
  const said: CpuUtterance[] = [];
  let n = 1000;
  for (let i = 0; i < lines; i++) {
    const r = nextTurn({ ...input, board, memory });
    expect(r.failures).toEqual([]);
    if (!r.utterance) break;
    said.push(r.utterance);
    for (const f of r.utterance.facts) board = applyFact(board, factId(`f${n++}`), f);
    memory = hear(memory, {
      speaker: r.utterance.speaker,
      facts: r.utterance.facts,
      utterance: r.utterance,
      opener: r.opener,
    });
  }
  return { said, memory };
}

/** あなたの発言を聞いたところ。 */
const after = (facts: readonly Fact[], speaker: PlayerId = P.A) => hear(emptyMemory(1), { speaker, facts });

describe('次の1発言', () => {
  it('朝のあいさつのあと、占い師が早いうちに CO して結果を言う', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { said } = talkOn(talkInput(day1, { seed, knowledge: seerK(P.B, P.H) }), 8);
      const at = said.findIndex((u) => u.facts.some((f) => f.kind === 'co' && f.by === P.B));
      expect(at).toBeGreaterThanOrEqual(0);
      expect(at).toBeLessThan(6);
      expect(said[at]!.facts).toEqual([
        { kind: 'talk', day: 1, by: P.B, mentions: said[at]!.line.mentions },
        { kind: 'co', day: 1, by: P.B, role: 'seer' },
        { kind: 'divine', day: 1, by: P.B, target: P.H, result: 'white' },
      ]);
    }
  });
  it('同じシードなら同じ会話、違うシードなら違いうる', () => {
    const run = (seed: number) =>
      talkOn(talkInput(day1, { seed, knowledge: seerK(P.B, P.H) }), 6)
        .said.map((u) => `${u.speaker}:${u.line.text}`)
        .join('|');
    expect(run(3)).toBe(run(3));
    expect(new Set([10, 11, 12, 13].map(run)).size).toBeGreaterThan(1);
  });
  it('質問された CPU がすぐ答え、答えたら質問は消える', () => {
    const facts = [rel(P.A, P.H, 'question')];
    for (let seed = 1; seed <= 10; seed++) {
      const input = talkInput([...day1, ...facts], { seed, memory: after(facts) });
      const { utterance } = nextTurn(input);
      expect(utterance).toMatchObject({
        speaker: P.H,
        to: P.A,
        intent: { category: 'answer', target: P.A, mustSpeak: true },
      });
      const heard = hear(input.memory, { speaker: P.H, facts: utterance!.facts, utterance: utterance! });
      expect(heard.threads.filter((t) => t.to === P.H)).toEqual([]);
    }
  });
  it('疑われた人は、たいていすぐ言い返す', () => {
    const facts = [rel(P.A, P.H, 'suspect')];
    let answered = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const input = talkInput([...day1, ...facts], {
        seed,
        memory: after(facts),
        knowledge: seerK(P.B, P.I),
      });
      const { said } = talkOn(input, 3);
      if (said.some((u) => u.speaker === P.H && u.to === P.A)) answered++;
    }
    expect(answered).toBeGreaterThan(24);
  });
  it('続けて同じ人が話すのは、返事と CO・結果報告のときだけ', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { said } = talkOn(talkInput(day1, { seed, knowledge: seerK(P.B, P.H) }), 20);
      for (let i = 1; i < said.length; i++)
        if (said[i]!.speaker === said[i - 1]!.speaker)
          expect(
            said[i]!.intent.reply !== undefined ||
              ['roleCo', 'resultReport'].includes(said[i]!.intent.category),
          ).toBe(true);
    }
  });
  it('必ず返すことのほかは、同じ人が同じ言い回しを1日に2回使わない', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { said } = talkOn(talkInput(day1, { seed, knowledge: seerK(P.B, P.H) }), 24);
      const used = said
        .filter((u) => !u.intent.mustSpeak && u.intent.category !== 'voteDeclare')
        .map((u) => `${u.speaker}:${u.line.setId}`);
      expect(new Set(used).size).toBe(used.length);
    }
  });
  it('最後のラウンドは投票宣言（投票先を言った文だけが宣言の事実になる）', () => {
    const facts: Fact[] = [
      ...day1,
      { kind: 'co', day: 1, by: P.B, role: 'seer' },
      { kind: 'divine', day: 1, by: P.B, target: P.E, result: 'black' },
    ];
    const memory = after([rel(P.A, P.E, 'suspect')]);
    const { said } = talkOn(talkInput(facts, { lastRound: true, memory }), 10);
    const declared = said.flatMap((u) =>
      u.facts.flatMap((f) => (f.kind === 'voteDeclare' ? [{ u, target: f.target }] : [])),
    );
    expect(declared.length).toBeGreaterThan(3);
    for (const d of declared) expect(d.u.line.mentions).toContain(d.target);
    // 1人が2回は宣言しない
    expect(new Set(declared.map((d) => d.u.speaker)).size).toBe(declared.length);
  });
  it('話せる CPU がいなければ、だれも話さない', () => {
    expect(nextTurn({ ...talkInput(day1), cpus: [] })).toEqual({ opener: false, failures: [] });
  });
});

describe('会話の流れと食い違うことを言わない（ADR 0024）', () => {
  it('返事を待っている人に、ほかの人が重ねて質問しない', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { said } = talkOn(talkInput(day1, { seed, round: 2, knowledge: seerK(P.B, P.H) }), 24);
      const pending = new Set<PlayerId>();
      for (const u of said) {
        pending.delete(u.speaker);
        for (const f of u.facts)
          if (f.kind === 'relation' && f.type === 'question' && u.intent.category === 'question') {
            expect(pending.has(f.to)).toBe(false);
            pending.add(f.to);
          }
      }
    }
  });
  it('役職を名乗った人は、黒を出されても「村人です」と言わない', () => {
    const facts: Fact[] = [
      ...day1,
      { kind: 'co', day: 1, by: P.B, role: 'seer' },
      { kind: 'divine', day: 1, by: P.B, target: P.H, result: 'white' },
      { kind: 'co', day: 1, by: P.G, role: 'seer' },
      { kind: 'divine', day: 1, by: P.G, target: P.B, result: 'black' },
    ];
    for (let seed = 1; seed <= 20; seed++) {
      const { utterance: u } = nextTurn(
        talkInput(facts, { seed, memory: after([facts[4]!], P.G), knowledge: seerK(P.B, P.H) }),
      );
      expect(u).toMatchObject({ speaker: P.B, intent: { category: 'object', topic: 'accused' } });
      expect(u!.line.text).not.toMatch(/村人|村だ|村よ/);
    }
  });
});

describe('聞いたことの記憶', () => {
  const heard = (memory: TalkMemory, speaker: PlayerId, facts: Fact[]) => hear(memory, { speaker, facts });
  it('向けられたことを、その人が返すまで覚えている', () => {
    let m = heard(emptyMemory(1), P.A, [rel(P.A, P.H, 'suspect')]);
    expect(m.threads).toEqual([{ to: P.H, at: 1, item: { from: P.A, kind: 'suspect' } }]);
    m = heard(m, P.C, [rel(P.C, P.A, 'agree')]);
    expect(m.threads).toHaveLength(1);
    m = heard(m, P.H, [rel(P.H, P.A, 'object')]);
    // H の反論は、疑った A への返事になり、こんどは A が返す番になる
    expect(m.threads).toEqual([{ to: P.A, at: 3, item: { from: P.H, kind: 'object' } }]);
    expect(m.objections.get(P.H)).toBe(1);
    expect(m.lastTalk.get(P.H)).toBe(3);
  });
  it('黒への言い返しは、だれに向けても1回で足りる', () => {
    const black: Fact = { kind: 'divine', day: 1, by: P.B, target: P.H, result: 'black' };
    const m = heard(emptyMemory(1), P.B, [black]);
    expect(m.threads).toEqual([{ to: P.H, at: 1, item: { from: P.B, kind: 'black' } }]);
    expect(threadUrgency(m, m.threads[0]!, plain)).toBe(10);
  });
  it('疑いへの返事は、時間がたつか、何度も言い返していると弱くなる。質問への答えは弱くならない', () => {
    const m = heard(heard(emptyMemory(1), P.A, [rel(P.A, P.H, 'suspect')]), P.A, [rel(P.A, P.H, 'question')]);
    const [suspect, question] = m.threads;
    expect(threadUrgency(m, suspect!, plain)).toBe(6);
    expect(threadUrgency({ ...m, objections: new Map([[P.H, 2]]) }, suspect!, plain)).toBeCloseTo(2.4, 12);
    expect(threadUrgency({ ...m, exchanges: new Map([['A|H', 6]]) }, suspect!, plain)).toBeCloseTo(1.2, 12);
    const late = { ...m, talks: 20 };
    expect(threadUrgency(late, suspect!, plain)).toBe(0);
    expect(threadUrgency(late, question!, plain)).toBe(10);
  });
  it('勘で疑った人に理由を聞いても、同じ文をくり返さない（CPU-18）', () => {
    const suspect: CpuUtterance = {
      speaker: P.H,
      intent: { self: P.H, mustSpeak: false, category: 'suspect', utterance: 'suspect', target: P.I },
      line: { setId: 'L-063', lineId: 'L-063-A', text: '', mentions: [P.I], utterance: 'suspect' },
      facts: [rel(P.H, P.I, 'suspect')],
    };
    const memory = hear(emptyMemory(1), { speaker: P.H, facts: suspect.facts, utterance: suspect });
    const input = talkInput([...day1, ...suspect.facts], { memory });
    const [answer] = runReply({ ...input, you: P.A, to: [P.H], topic: 'reason' });
    expect(answer!.intent).toMatchObject({ category: 'suspect', force: 'L-063' });
    expect(answer!.line.setId).not.toBe('L-063');
  });
  it('強気は疑いに強く言い返して長く言い合い、穏やかは早く切り上げる（CPU-18）', () => {
    const m = heard(emptyMemory(1), P.A, [rel(P.A, P.H, 'suspect')]);
    const at = (n: number, t: Parameters<typeof temperamentOf>) =>
      threadUrgency({ ...m, exchanges: new Map([['A|H', n]]) }, m.threads[0]!, temperamentOf(...t));
    expect(at(0, ['bold'])).toBeGreaterThan(at(0, ['calm']));
    expect(at(5, ['bold'])).toBe(at(0, ['bold']));
    expect(at(5, ['calm'])).toBeLessThan(at(0, ['calm']) * 0.5);
  });
  it('「考えは変えない」と言われたばかりなら、反論への返事を控える', () => {
    const m = heard(emptyMemory(1), P.H, [rel(P.H, P.A, 'object')]);
    // 自分が前にも言っていれば、また言うのは控えめにする
    const before = {
      ...m,
      total: 20,
      used: new Map([
        ['L-170', 2],
        ['A|L-170', 2],
      ]),
    };
    expect(threadUrgency(before, m.threads[0]!, plain)).toBeCloseTo(1.5, 12);
    expect(threadUrgency(m, m.threads[0]!, plain)).toBe(3);
    expect(threadUrgency({ ...m, used: new Map([['L-170', m.total]]) }, m.threads[0]!, plain)).toBeCloseTo(
      0.9,
      12,
    );
  });
  it('本物だと言った占い師を、日をまたいで覚えている。偽物だと言うか、自分に黒を出されたら忘れる（CPU-17）', () => {
    const says = (m: TalkMemory, speaker: PlayerId, setId: string, about: PlayerId) =>
      hear(m, {
        speaker,
        facts: [],
        utterance: {
          speaker,
          intent: { self: speaker, mustSpeak: false, category: 'truthAnalysis', utterance: 'truthAnalysis' },
          line: { setId, lineId: `${setId}-A`, text: '', mentions: [about], utterance: 'truthAnalysis' },
          facts: [],
        },
      });
    const m = says(emptyMemory(1), P.G, 'L-201', P.A);
    expect(m.vouches.get(P.G)).toBe(P.A);
    expect(emptyMemory(2, m).vouches.get(P.G)).toBe(P.A);
    // ほかの人を偽物だと言っても変わらない
    expect(says(m, P.G, 'L-202', P.F).vouches.get(P.G)).toBe(P.A);
    expect(says(m, P.G, 'L-202', P.A).vouches.has(P.G)).toBe(false);
    expect(says(m, P.G, 'L-155', P.F).vouches.get(P.G)).toBe(P.F);
    // 偽物だと言った占い師も覚えていて、本物だと言い直したら忘れる
    const fake = says(m, P.G, 'L-202', P.F);
    expect([...emptyMemory(2, fake).disowns.get(P.G)!]).toEqual([P.F]);
    expect(says(fake, P.G, 'L-155', P.F).disowns.get(P.G)!.size).toBe(0);
    const black = (by: PlayerId): Fact => ({ kind: 'divine', day: 1, by, target: P.G, result: 'black' });
    expect(heard(m, P.A, [black(P.A)]).vouches.has(P.G)).toBe(false);
    expect(heard(m, P.F, [black(P.F)]).vouches.get(P.G)).toBe(P.A);
  });
  it('きょう最後に怪しいと言った人を覚えている。庇うか、次の日になったら忘れる（CPU-17）', () => {
    const m = heard(emptyMemory(1), P.G, [rel(P.G, P.A, 'suspect')]);
    expect(m.accuses.get(P.G)).toBe(P.A);
    expect(heard(m, P.G, [rel(P.G, P.F, 'suspect')]).accuses.get(P.G)).toBe(P.F);
    // ほかの人の発言や、ほかの人を庇ったことでは変わらない
    expect(heard(m, P.H, [rel(P.H, P.F, 'suspect')]).accuses.get(P.G)).toBe(P.A);
    expect(heard(m, P.G, [rel(P.G, P.F, 'defend')]).accuses.get(P.G)).toBe(P.A);
    expect(heard(m, P.G, [rel(P.G, P.A, 'defend')]).accuses.has(P.G)).toBe(false);
    // 反論を聞いて「言いすぎた」と引っこめたとき（L-169）も忘れる
    const answers = (setId: string, to: PlayerId) =>
      hear(m, {
        speaker: P.G,
        facts: [],
        utterance: {
          speaker: P.G,
          to,
          intent: { self: P.G, mustSpeak: false, category: 'answer', utterance: 'answer' },
          line: { setId, lineId: `${setId}-A`, text: '', mentions: [to], utterance: 'answer' },
          facts: [],
        },
      });
    expect(answers('L-169', P.A).accuses.has(P.G)).toBe(false);
    expect(answers('L-169', P.F).accuses.get(P.G)).toBe(P.A);
    expect(answers('L-170', P.A).accuses.get(P.G)).toBe(P.A);
    expect(emptyMemory(2, m).accuses.size).toBe(0);
  });
  it('自分の考えを言った人を、日をまたいで覚えている。多数派に合わせるだけの宣言は数えない（CPU-17）', () => {
    const says = (m: TalkMemory, setId: string, utterance: UtteranceCategory, category: CpuLineCategory) =>
      hear(m, {
        speaker: P.G,
        facts: [],
        utterance: {
          speaker: P.G,
          intent: { self: P.G, mustSpeak: false, category, utterance },
          line: { setId, lineId: `${setId}-A`, text: '', mentions: [P.A], utterance },
          facts: [],
        },
      });
    const m = emptyMemory(1);
    expect(says(m, 'L-254', 'chat', 'chat').opined.has(P.G)).toBe(false);
    expect(says(m, 'L-127', 'question', 'question').opined.has(P.G)).toBe(false);
    expect(says(m, 'L-050', 'voteDeclare', 'voteDeclare').opined.has(P.G)).toBe(false);
    expect(says(m, 'L-047', 'voteDeclare', 'voteDeclare').opined.has(P.G)).toBe(true);
    expect(says(m, 'L-155', 'answer', 'answer').opined.has(P.G)).toBe(true);
    const told = says(m, 'L-202', 'truthAnalysis', 'truthAnalysis');
    expect(told.opined.has(P.G)).toBe(true);
    expect(emptyMemory(2, told).opined.has(P.G)).toBe(true);
    // あなたの発言は文が分からないので、投票先を言ったかで見る
    expect(heard(m, P.A, [{ kind: 'voteDeclare', day: 1, by: P.A, target: P.G }]).opined.has(P.A)).toBe(true);
    expect(heard(m, P.A, []).opined.has(P.A)).toBe(false);
  });
  it('次の日は、返していないことを忘れ、使った言い回しだけ覚えている', () => {
    const m = { ...heard(emptyMemory(1), P.A, [rel(P.A, P.H, 'suspect')]), used: new Map([['L-047', 1]]) };
    expect(emptyMemory(2, m)).toMatchObject({ day: 2, talks: 0, total: 1, threads: [], used: m.used });
  });
});

describe('直前の発言の見方（cueOf）', () => {
  const cue = (facts: Fact[]) => cueOf({ speaker: P.A, facts });
  const talk: Fact = { kind: 'talk', day: 1, by: P.A, mentions: [] };
  it('大事なことから見る', () => {
    const co: Fact = { kind: 'co', day: 1, by: P.A, role: 'seer' };
    const black: Fact = { kind: 'divine', day: 1, by: P.A, target: P.H, result: 'black' };
    const vote: Fact = { kind: 'voteDeclare', day: 1, by: P.A, target: P.E };
    expect(cue([talk, co, black])).toEqual({ speaker: P.A, act: 'divineReport', about: P.H, color: 'black' });
    expect(cue([{ ...black, kind: 'medium' }]).act).toBe('mediumReport');
    expect(cue([rel(P.A, P.E, 'suspect'), co])).toEqual({ speaker: P.A, act: 'co' });
    expect(cue([rel(P.A, P.E, 'suspect'), vote])).toEqual({ speaker: P.A, act: 'voteDeclare', about: P.E });
    expect(cue([rel(P.A, P.E, 'suspect')])).toEqual({ speaker: P.A, act: 'suspect', about: P.E });
    expect(cue([rel(P.A, P.E, 'question')])).toEqual({ speaker: P.A, act: 'question', to: P.E });
    expect(cue([talk])).toEqual({ speaker: P.A, act: 'chat' });
  });
});

describe('文が言ったことだけを事実にする', () => {
  const set = (id: string) => talkSets.find((s) => s.id === id)!;
  const line = (setId: string, utterance: CpuIntent['utterance'], mentions: PlayerId[] = []) => ({
    setId,
    lineId: 'x',
    text: '',
    utterance,
    mentions,
  });
  const base: CpuIntent = { self: P.D, mustSpeak: true, category: 'roleCo', utterance: 'co' };
  it('対抗を偽物と言う文（L-017）は結果を言っていない', () => {
    const intent: CpuIntent = {
      ...base,
      claimRole: 'seer',
      result: { kind: 'divine', target: P.H, color: 'white' },
      target: P.H,
    };
    const facts = factsOfLine(2, intent, set('L-017'), line('L-017', 'co', [P.B]), 'werewolf');
    expect(facts.map((f) => f.kind)).toEqual(['talk', 'co']);
  });
  it('人狼の終盤 CO は本当の役職で、村人がその文を使っても CO にしない', () => {
    const last = line('L-024', 'co');
    expect(factsOfLine(3, base, set('L-024'), last, 'werewolf')).toContainEqual({
      kind: 'co',
      day: 3,
      by: P.D,
      role: 'werewolf',
    });
    expect(factsOfLine(3, base, set('L-024'), last, 'villager').map((f) => f.kind)).toEqual(['talk']);
  });
  it('質問は名前を出した人へ、疑いに乗る文は、乗った相手への同意と疑い', () => {
    const q: CpuIntent = { ...base, category: 'question', utterance: 'question', target: P.E };
    expect(factsOfLine(2, q, set('L-125'), line('L-125', 'question', [P.E]), 'villager')).toContainEqual({
      ...rel(P.D, P.E, 'question'),
      day: 2,
    });
    const join: CpuIntent = { ...base, category: 'agree', utterance: 'agree', target: P.B, target2: P.E };
    const facts = factsOfLine(1, join, set('L-101'), line('L-101', 'agree', [P.E]), 'villager');
    expect(facts).toContainEqual(rel(P.D, P.B, 'agree'));
    expect(facts).toContainEqual(rel(P.D, P.E, 'suspect'));
  });
});

describe('あなたの質問への受け答え（UX-08）', () => {
  const ask = (facts: readonly Fact[], to: readonly PlayerId[], topic?: QuestionTopic) =>
    runReply({ ...talkInput(facts), you: P.A, to, ...(topic ? { topic } : {}) });
  it('質問された CPU がすぐ答える（話題に合う答え）', () => {
    const r = ask([...day1, rel(P.A, P.H, 'question')], [P.H], 'vote');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({
      speaker: P.H,
      to: P.A,
      intent: { category: 'answer', target: P.A, topic: 'vote', mustSpeak: true },
    });
  });
  it('みんなへの質問は、生きている CPU が席順に1人ずつ答える', () => {
    const cpus = talkInput(day1).players.slice(1);
    const r = ask(day1, cpus);
    expect(r.map((u) => u.speaker)).toEqual(cpus);
    expect(r.every((u) => u.intent.category === 'answer')).toBe(true);
  });
  it('質問された人が CPU でなければ誰も答えない', () => {
    expect(ask(day1, [P.A])).toEqual([]);
  });
});

it('事実は盤面に足せる', () => {
  const input = talkInput(day1, { knowledge: seerK(P.B, P.H) });
  const { said } = talkOn(input, 8);
  const board = boardOf(input.players, [...day1, ...said.flatMap((u) => u.facts)]);
  expect(board.cos.some((c) => c.by === P.B && c.role === 'seer')).toBe(true);
});
