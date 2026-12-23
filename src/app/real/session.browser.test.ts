import { afterEach, describe, expect, it } from 'vitest';
import { regulationOf } from '@domain/test-support/builders';
import { gameId, type FactEntry, type FactId, type PlayerId } from '@domain/types';
import type { StopResult } from '@workers/speech.worker';
import { openDb, type VillageLogDb } from '@storage/schema';
import { RealSession, type BrainPort, type SpeechPort } from './session';

const P = ['p1', 'p2', 'p3'] as PlayerId[];
const G = gameId('real-session');
const seg = (text: string, confidence = 0.95) => ({ text, confidence, startMs: 0, endMs: 10 });
let db: VillageLogDb | undefined;
afterEach(() => {
  db?.close();
  db = undefined;
});

function fakes(
  script: StopResult['final'][],
  opts: { failStart?: boolean; failStop?: boolean; stopDelay?: number } = {},
) {
  const calls: string[] = [];
  let n = 0;
  const speech: SpeechPort = {
    start: () => {
      calls.push('start');
      return opts.failStart ? Promise.reject(new Error('マイクが使えない')) : Promise.resolve();
    },
    stop: async () => {
      calls.push('stop');
      if (opts.failStop) throw new Error('マイクが止まった');
      if (opts.stopDelay) await new Promise((r) => setTimeout(r, opts.stopDelay));
      return { final: script[n++] ?? null, segments: [], bufferCleared: true };
    },
  };
  let f = 0;
  const brain: BrainPort = {
    input: (req, _at, src) => {
      calls.push(`input:${req.speaker ?? '-'}:${req.text}`);
      const entries: FactEntry[] =
        req.speaker === undefined
          ? []
          : [
              {
                id: `f${f++}` as FactId,
                fact: { kind: 'co', day: req.day, by: req.speaker, role: 'seer' },
                status: (req.heard ?? 1) >= 0.9 ? 'confirmed' : 'pending',
                confidence: req.heard ?? 1,
                at: 1,
                ...(src ? { sourceUtteranceId: src } : {}),
              },
            ];
      return Promise.resolve({ understanding: {} as never, entries, ms: { understand: 1, record: 1 } });
    },
    setStatus: () => Promise.resolve(),
    retract: (id, at) => {
      calls.push(`retract:${id}`);
      return Promise.resolve({
        id: `x${f++}` as FactId,
        at,
        fact: { kind: 'retract', factId: id },
        status: 'confirmed' as const,
      });
    },
    infer: () => Promise.resolve(undefined),
    summary: () => Promise.resolve(undefined),
    appendEntries: () => Promise.resolve(),
    nextSpeakers: () => Promise.resolve([P[2]!]),
    reassignUtterance: () => Promise.resolve([]),
    addFacts: (facts, at) =>
      Promise.resolve(
        facts.map((fact) => ({
          id: `m${f++}` as FactId,
          at,
          fact,
          status: 'confirmed' as const,
          confidence: 1,
        })),
      ),
  };
  return { speech, brain, calls };
}

async function session(f: ReturnType<typeof fakes>, restore?: ConstructorParameters<typeof RealSession>[1]) {
  db ??= await openDb(`real-session-${crypto.randomUUID()}`);
  return new RealSession(
    {
      db,
      gameId: G,
      players: P.map((id, i) => ({ id, name: ['あなた', 'タク', 'レン'][i]! })),
      regulation: regulationOf({ villager: 2, werewolf: 1 }),
      knowledge: { privateResults: [] },
      speech: f.speech,
      brain: f.brain,
      now: () => 1,
      clock: () => performance.now(),
      setTimer: () => undefined,
    },
    restore,
  );
}

describe('RealSession（REAL-05）', () => {
  it('押す・離す・席のタップを順に処理し、離すより前の話者で記録する', async () => {
    const f = fakes([seg('占い師COします'), seg('私も占い師です')], { stopDelay: 20 });
    const s = await session(f);
    void s.press('p2');
    const first = s.release();
    void s.press('p3');
    const second = s.release();
    await Promise.all([first, second]);
    expect(f.calls).toEqual([
      'start',
      'stop',
      'input:p2:占い師COします',
      'start',
      'stop',
      'input:p3:私も占い師です',
    ]);
    expect(s.view.value.lines.map((l) => l.name)).toEqual(['タク', 'レン']);
    expect(s.view.value.next).toEqual(['p3']);
  });

  it('離したときに音声認識が失敗しても、録音中のまま止まらず、手入力を案内する（REAL-11）', async () => {
    const s = await session(fakes([], { failStop: true }));
    await s.press('p2');
    expect(await s.release()).toBeUndefined();
    expect(s.view.value).toMatchObject({ recording: false, notice: { kind: 'speechFailed' }, lines: [] });
    expect(await s.press('p2')).toBe(true);
  });

  it('話者を付け替えると、ログの行と保存した発言の話者が変わる（REAL-08）', async () => {
    const s = await session(fakes([seg('占い師COします')]));
    await s.press('p2');
    await s.release();
    const line = s.view.value.lines[0]!;
    await s.reassign(line.id, 'p3');
    expect(s.view.value.lines[0]).toMatchObject({ speaker: 'p3', name: 'レン' });
    expect(await db!.utterances.get(line.id)).toMatchObject({ speaker: 'p3', speakerStatus: 'known' });
    // 同じ話者・手入力の行は何もしない
    await s.reassign(line.id, 'p3');
    await s.reassign('none', 'p1');
    expect(s.view.value.lines).toHaveLength(1);
  });

  it('音声が使えなければ録音を止め、手入力を案内する', async () => {
    const s = await session(fakes([], { failStart: true }));
    expect(await s.press(null)).toBe(false);
    expect(s.view.value).toMatchObject({
      recording: false,
      notice: { kind: 'speechFailed', error: 'マイクが使えない' },
    });
    expect(await s.release()).toBeUndefined();
  });

  it('認識の信頼度を brain に渡し、低ければ確認待ちに出す', async () => {
    const s = await session(fakes([seg('占い師COします', 0.7)]));
    await s.press('p2');
    await s.release();
    expect(s.view.value.pending).toEqual([{ factId: 'f0', label: 'タク: 占い師CO' }]);
    expect(s.view.value.undoable).toEqual([]);
  });

  it('手入力の処刑・襲撃で死亡にし、段階を議論 → 投票 → 夜 → 次の日へ進める（F-06・F-07）', async () => {
    const s = await session(fakes([]));
    await s.manual([{ kind: 'co', day: 1, by: P[1]!, role: 'seer' }]);
    expect(s.view.value.lines.at(-1)).toMatchObject({ name: '手入力', text: 'タク: 占い師CO' });
    await s.advance();
    expect(s.view.value).toMatchObject({ day: 1, phase: 'vote' });
    await s.manual([{ kind: 'execute', day: 1, target: P[2]! }]);
    expect(s.view.value.dead).toEqual(['p3']);
    expect(s.view.value.lines.at(-1)).toMatchObject({ name: '手入力', text: '処刑: レン' });
    await s.advance();
    expect(s.view.value).toMatchObject({ day: 1, phase: 'night' });
    await s.advance();
    expect(s.view.value).toMatchObject({ day: 2, phase: 'day' });
    // 段階の事実はログの行にしない
    expect(s.view.value.lines).toHaveLength(2);
  });

  it('同じ人に入れた票をまとめて1行で記録し、入れ直しは後のものにし、再開しても同じに戻す（UX-16）', async () => {
    const s = await session(fakes([]));
    const vote = (by: PlayerId, target: PlayerId) => ({
      kind: 'vote' as const,
      day: 1,
      by,
      target,
      runoff: false,
    });
    await s.advance();
    await s.manual([vote(P[0]!, P[2]!), vote(P[1]!, P[2]!)]);
    expect(s.view.value.lines.map((l) => [l.text, l.tags])).toEqual([
      ['あなた・タク: 投票: レン', ['投票: レン']],
    ]);
    await s.manual([vote(P[2]!, P[0]!)]);
    await s.manual([vote(P[0]!, P[1]!)]);
    const votes = [
      { by: 'p1', target: 'p2' },
      { by: 'p2', target: 'p3' },
      { by: 'p3', target: 'p1' },
    ];
    expect(s.view.value.votes).toEqual(votes);

    const log = (await db!.facts.where('gameId').equals(G).toArray()) as unknown as FactEntry[];
    const again = await session(fakes([]), { utterances: [], log });
    expect(again.view.value.votes).toEqual(votes);
    expect(again.view.value.lines.map((l) => l.text)).toEqual(s.view.value.lines.map((l) => l.text));

    // 次の日は、票を数え直す
    await s.advance();
    expect(s.view.value.votes).toHaveLength(3);
    await s.advance();
    expect(s.view.value).toMatchObject({ day: 2, votes: [] });
  });

  it('票を訂正すると、前の票を取り消して入れ直すか消し、ログの行も合わせ、再開しても同じに戻す（UX-19）', async () => {
    const f = fakes([]);
    const s = await session(f);
    const vote = (by: PlayerId, target: PlayerId) => ({
      kind: 'vote' as const,
      day: 1,
      by,
      target,
      runoff: false,
    });
    const texts = () => s.view.value.lines.map((l) => l.text);
    const same = async () => {
      const log = (await db!.facts.where('gameId').equals(G).toArray()) as unknown as FactEntry[];
      const again = await session(fakes([]), { utterances: [], log });
      expect(again.view.value.votes).toEqual(s.view.value.votes);
      expect(again.view.value.lines).toEqual(s.view.value.lines);
      return again;
    };
    await s.advance();
    await s.manual([vote(P[0]!, P[2]!), vote(P[1]!, P[2]!)]);

    // まとめて入れた票のうち、1人だけ直す
    await s.correctVote('p1', 'p2');
    expect(s.view.value.votes).toEqual([
      { by: 'p2', target: 'p3' },
      { by: 'p1', target: 'p2' },
    ]);
    expect(texts()).toEqual(['タク: 投票: レン', 'あなた: 投票: タク']);
    await same();

    // 入れ直して隠れていた票も、消すときに一緒に取り消す（前の票が戻らない）
    await s.manual([vote(P[0]!, P[2]!)]);
    await s.correctVote('p1');
    expect(s.view.value.votes).toEqual([{ by: 'p2', target: 'p3' }]);
    expect(texts()).toEqual(['タク: 投票: レン']);
    expect(f.calls.filter((c) => c.startsWith('retract'))).toHaveLength(3);
    const again = await same();

    // 票のない人・同じ投票先は何もしない。開き直した後も訂正できる
    await s.correctVote('p1', 'p2');
    await s.correctVote('p2', 'p3');
    expect(f.calls.filter((c) => c.startsWith('retract'))).toHaveLength(3);
    await again.correctVote('p2');
    expect(again.view.value).toMatchObject({ votes: [], lines: [] });
  });

  it('再開では保存した発言・確認待ち・話者未定を戻し、発言の番号を続ける', async () => {
    db ??= await openDb(`real-session-${crypto.randomUUID()}`);
    const utterances = [
      { id: `${G}:r0`, gameId: G, day: 2, at: 1, speaker: P[1]!, speakerStatus: 'known' as const, text: 'a' },
      {
        id: `${G}:r1`,
        gameId: G,
        day: 2,
        at: 2,
        speakerStatus: 'unknown' as const,
        text: 'b',
        confidence: 0.9,
      },
    ];
    const log: FactEntry[] = [
      { id: 'f7' as FactId, fact: { kind: 'phase', day: 2, phase: 'vote' }, status: 'confirmed', at: 1 },
      { id: 'f8' as FactId, fact: { kind: 'attack', day: 2, target: P[2]! }, status: 'confirmed', at: 1 },
      {
        id: 'f9' as FactId,
        fact: { kind: 'co', day: 2, by: P[1]!, role: 'seer' },
        status: 'pending',
        confidence: 0.6,
        at: 1,
        sourceUtteranceId: `${G}:r0`,
      },
    ];
    await db.utterances.bulkPut(utterances);
    const f = fakes([seg('c')]);
    const s = await session(f, { utterances, log });
    expect(s.view.value).toMatchObject({ day: 2, phase: 'vote', dead: ['p3'], awaitingSpeaker: true });
    expect(s.view.value.lines.map((l) => [l.name, l.tags])).toEqual([
      ['タク', ['占い師CO']],
      ['手入力', ['襲撃: レン']],
      ['話者未定', []],
    ]);
    expect(s.view.value.pending).toEqual([{ factId: 'f9', label: 'タク: 占い師CO' }]);
    // 戻した話者未定の発言に席のタップで話者を付ける
    await s.assign('p3');
    expect(f.calls).toEqual(['input:p3:b']);
    await s.press('p2');
    await s.release();
    expect(await db.utterances.get(`${G}:r2`)).toMatchObject({ text: 'c' });
    expect(await db.utterances.get(`${G}:r0`)).toMatchObject({ text: 'a' });
  });
});
