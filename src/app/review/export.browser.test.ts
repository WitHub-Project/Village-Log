import { afterEach, describe, expect, it } from 'vitest';
import { logOf, P, regulationOf } from '@domain/test-support/builders';
import { gameId, type Fact } from '@domain/types';
import { finishGame, loadSavedGame, recordFacts, startGame, type GameVersions } from '@storage/games';
import { openDb, type VillageLogDb } from '@storage/schema';
import { canExport, ExportError, exportGame, exportText, factLine, importGame } from './export';

const opened: VillageLogDb[] = [];
async function db() {
  const d = await openDb(`export-${crypto.randomUUID()}`);
  opened.push(d);
  return d;
}
afterEach(async () => {
  for (const d of opened.splice(0)) {
    d.close();
    await d.delete();
  }
});

const versions: GameVersions = { app: '0.1.0', engine: '1', content: 'abc', aiCore: 'fake' };
const regulation = regulationOf({ werewolf: 1, seer: 1, madman: 1, villager: 2 });
const facts: Fact[] = [
  { kind: 'phase', day: 1, phase: 'day' },
  { kind: 'co', day: 1, by: P.B, role: 'seer' },
  { kind: 'divine', day: 1, by: P.B, target: P.C, result: 'black' },
  { kind: 'relation', day: 1, from: P.D, to: P.C, type: 'defend' },
  { kind: 'vote', day: 1, by: P.A, target: P.C, runoff: false },
  { kind: 'execute', day: 1, target: P.C },
];
const NAMES = ['あなた', 'アリス', 'タク', 'ミオ', 'ケイ'];

async function seed(d: VillageLogDb, id: string, pillar: 'solo' | 'real') {
  const g = gameId(id);
  await startGame(
    d,
    { id: g, pillar, mode: pillar === 'solo' ? 'battle' : 'recorder', regulation, you: P.A, startedAt: 100 },
    [P.A, P.B, P.C, P.D, P.E].map((p, i) => ({ id: p, name: NAMES[i]!, seat: i })),
    versions,
  );
  await recordFacts(d, g, logOf(facts));
  await d.utterances.put({
    id: `${id}:1`,
    gameId: g,
    day: 1,
    at: 1.5,
    speaker: P.B,
    speakerStatus: 'known',
    text: '占い師です',
  });
  return g;
}

describe('書き出しと読み込み（REAL-09）', () => {
  it('ソロは終わるまで書き出せない（ネタバレ防止）。リアルはいつでも', async () => {
    const d = await db();
    const solo = await seed(d, 'solo', 'solo');
    await expect(exportGame(d, solo, 1)).rejects.toBeInstanceOf(ExportError);
    await finishGame(d, solo, { endedAt: 200, winner: 'village' });
    await expect(exportGame(d, solo, 1)).resolves.toMatchObject({
      format: 'village-log-game',
      schemaVersion: 1,
    });
    const real = await seed(d, 'real', 'real');
    await expect(exportGame(d, real, 1)).resolves.toBeDefined();
    expect(canExport({ pillar: 'solo', status: 'playing' })).toBe(false);
    await expect(exportGame(d, gameId('none'), 1)).rejects.toThrow('ゲームがない');
  });

  it('JSON を書き出して別の端末で読み込むと、同じゲームになる', async () => {
    const d = await db();
    const g = await seed(d, 'g1', 'real');
    const json = JSON.stringify(await exportGame(d, g, 300));
    const other = await db();
    const r = await importGame(other, json, () => 'new-id');
    expect(r).toEqual({ ok: true, gameId: 'g1' });
    const a = await loadSavedGame(d, g);
    const b = await loadSavedGame(other, g);
    expect(b?.log).toEqual(a?.log);
    expect(b?.players).toEqual(a?.players);
    expect(await other.utterances.where('gameId').equals(g).count()).toBe(1);
    // 同じ ID がもうあれば新しい ID で入れる
    expect(await importGame(other, json, () => 'copy-1')).toEqual({ ok: true, gameId: 'copy-1' });
    expect((await loadSavedGame(other, gameId('copy-1')))?.log).toHaveLength(facts.length);
  });

  it('形が違うものは何も入れずに、どこが違うかを返す', async () => {
    const d = await db();
    expect(await importGame(d, 'not json', () => 'x')).toEqual({
      ok: false,
      issues: ['JSON として読めない'],
    });
    const g = await seed(d, 'g2', 'real');
    const x = await exportGame(d, g, 1);
    const other = await db();
    const wrongVersion = await importGame(other, JSON.stringify({ ...x, schemaVersion: 2 }), () => 'x');
    expect(wrongVersion.ok).toBe(false);
    const badFact = await importGame(
      other,
      JSON.stringify({ ...x, facts: [{ ...x.facts[0], status: 'maybe' }] }),
      () => 'x',
    );
    expect(badFact.ok).toBe(false);
    if (!badFact.ok) expect(badFact.issues[0]).toContain('facts.0.status');
    expect(await other.games.count()).toBe(0);
    expect(await other.facts.count()).toBe(0);
  });

  it('テキストは日ごとに事実と発言を並べ、終わっていれば役職と勝敗を出す', async () => {
    const d = await db();
    const g = await seed(d, 'g3', 'solo');
    await finishGame(d, g, { endedAt: 200, winner: 'village' });
    await d.players.where('[gameId+id]').equals([g, P.C]).modify({ role: 'werewolf' });
    const text = exportText(await exportGame(d, g, 1));
    expect(text).toContain('■ 1日目');
    expect(text).toContain('アリスさん: 占い師CO');
    expect(text).toContain('アリスさん: 占い タクさん は黒');
    expect(text).toContain('ミオさん → タクさん: 庇い');
    expect(text).toContain('アリス「占い師です」');
    expect(text).toContain('勝ち: 村人陣営');
    expect(text).toContain('タク: 人狼');
    expect(text.indexOf('アリスさん: 占い師CO')).toBeLessThan(text.indexOf('アリス「占い師です」'));
    expect(factLine(logOf([{ kind: 'phase', day: 1, phase: 'day' }])[0]!, String)).toBeUndefined();
  });
});
