import * as v from 'valibot';
import { ROLES, type FactEntry, type GameId, type PlayerId, type Role } from '@domain/types';
import { loadSavedGame } from '@storage/games';
import type { GameRecord, PlayerRecord, UtteranceRecord, VillageLogDb } from '@storage/schema';
import { calledName } from '../shared/names';

/**
 * 書き出しと読み込み（REAL-09。仕様 10、F-14）。利用者が操作したときだけ行う。
 * - JSON（スキーマ版つき）とテキスト。ソロは終わったあとだけ書き出せる（ネタバレ防止）
 * - 読み込みは Valibot で検証し、同じ ID のゲームがあれば新しい ID にする
 */
export const EXPORT_FORMAT = 'village-log-game';
export const EXPORT_SCHEMA_VERSION = 1;

export class ExportError extends Error {
  override readonly name = 'ExportError';
}

export interface GameExport {
  readonly format: typeof EXPORT_FORMAT;
  readonly schemaVersion: typeof EXPORT_SCHEMA_VERSION;
  readonly exportedAt: number;
  readonly game: GameRecord;
  readonly players: readonly Omit<PlayerRecord, 'gameId'>[];
  readonly facts: readonly FactEntry[];
  readonly utterances: readonly Omit<UtteranceRecord, 'gameId'>[];
}

/** 書き出せるか（ソロは終わったあとだけ）。 */
export function canExport(game: Pick<GameRecord, 'pillar' | 'status'>): boolean {
  return game.pillar !== 'solo' || game.status === 'ended';
}

export async function exportGame(db: VillageLogDb, id: GameId, now: number): Promise<GameExport> {
  const saved = await loadSavedGame(db, id);
  if (!saved) throw new ExportError(`ゲームがない: ${id}`);
  if (!canExport(saved.game)) throw new ExportError('ソロのゲームは終わってから書き出せる');
  const utterances = await db.utterances.where('gameId').equals(id).toArray();
  return {
    format: EXPORT_FORMAT,
    schemaVersion: EXPORT_SCHEMA_VERSION,
    exportedAt: now,
    game: saved.game,
    players: saved.players.map(({ gameId: _g, ...p }) => p),
    facts: saved.log,
    utterances: utterances.sort((a, b) => a.at - b.at).map(({ gameId: _g, ...u }) => u),
  };
}

// ---- テキスト ----

const ROLE_JA: Record<Role, string> = {
  villager: '村人',
  seer: '占い師',
  medium: '霊能者',
  knight: '騎士',
  werewolf: '人狼',
  madman: '狂人',
};
const COLOR_JA = { white: '白', black: '黒' } as const;
const RELATION_JA = {
  suspect: '疑い',
  defend: '庇い',
  agree: '同意',
  object: '反論',
  question: '質問',
  answer: '回答',
} as const;

/** 事実を1行の文に（定型。文を作らず、名前と項目を並べるだけ）。 */
export function factLine(e: FactEntry, nameOf: (p: PlayerId) => string): string | undefined {
  const f = e.fact;
  const n = (p: PlayerId) => `${calledName(nameOf(p))}さん`;
  switch (f.kind) {
    case 'co':
      return `${n(f.by)}: ${ROLE_JA[f.role]}CO`;
    case 'coWithdraw':
      return `${n(f.by)}: CO を取り下げ`;
    case 'nonCo':
      return `${n(f.by)}: 役職なし（非CO）`;
    case 'divine':
      return `${n(f.by)}: 占い ${n(f.target)} は${COLOR_JA[f.result]}`;
    case 'medium':
      return `${n(f.by)}: 霊能 ${n(f.target)} は${COLOR_JA[f.result]}`;
    case 'guardClaim':
      return `${n(f.by)}: 護衛 ${n(f.target)}`;
    case 'voteDeclare':
      return `${n(f.by)}: 投票先は ${n(f.target)}`;
    case 'vote':
      return `投票${f.runoff ? '（決選）' : ''}: ${n(f.by)} → ${n(f.target)}`;
    case 'execute':
      return `処刑: ${n(f.target)}`;
    case 'attack':
      return `襲撃: ${n(f.target)}`;
    case 'suddenDeath':
      return `突然死: ${n(f.target)}`;
    case 'relation':
      return `${n(f.from)} → ${n(f.to)}: ${RELATION_JA[f.type]}`;
    case 'talk':
    case 'phase':
    case 'retract':
      return undefined;
  }
}

/** 人が読むテキスト（日ごとの見出し、事実と発言、終わっていれば役職と勝敗）。 */
export function exportText(x: GameExport): string {
  const names = new Map(x.players.map((p) => [p.id, p.name]));
  const nameOf = (p: PlayerId) => names.get(p) ?? String(p);
  const out: string[] = [`Village Log ゲームの記録（${x.game.pillar === 'solo' ? 'ソロ' : 'リアル'}）`];
  out.push(`参加者: ${x.players.map((p) => p.name).join('、')}`);
  const days = new Set<number>([
    ...x.facts.map((e) => ('day' in e.fact ? e.fact.day : 0)),
    ...x.utterances.map((u) => u.day),
  ]);
  for (const day of [...days].sort((a, b) => a - b)) {
    out.push('', day === 0 ? '■ 初日の夜' : `■ ${day}日目`);
    const lines = [
      ...x.facts
        .filter((e) => e.status !== 'rejected' && ('day' in e.fact ? e.fact.day : 0) === day)
        .map((e) => ({ at: e.at, text: factLine(e, nameOf) })),
      ...x.utterances
        .filter((u) => u.day === day && u.text)
        .map((u) => ({ at: u.at, text: `${u.speaker ? nameOf(u.speaker) : '（話者未定）'}「${u.text}」` })),
    ];
    for (const l of lines.sort((a, b) => a.at - b.at)) if (l.text) out.push(l.text);
  }
  if (x.game.status === 'ended') {
    out.push('', '■ 結果');
    if (x.game.winner) out.push(`勝ち: ${x.game.winner === 'village' ? '村人陣営' : '人狼陣営'}`);
    for (const p of x.players) if (p.role) out.push(`${p.name}: ${ROLE_JA[p.role]}`);
  }
  return out.join('\n') + '\n';
}

// ---- 読み込み ----

const id = v.pipe(v.string(), v.minLength(1), v.maxLength(64));
const day = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(99));
const FactSchema = v.looseObject({ kind: v.string(), day: v.optional(day) });
const EntrySchema = v.object({
  id,
  at: v.number(),
  fact: FactSchema,
  status: v.picklist(['pending', 'confirmed', 'rejected']),
  sourceUtteranceId: v.optional(v.string()),
  confidence: v.optional(v.number()),
});
const PlayerSchema = v.looseObject({
  id,
  name: v.pipe(v.string(), v.maxLength(40)),
  role: v.optional(v.picklist(ROLES)),
});
const UtteranceSchema = v.looseObject({
  id,
  day,
  at: v.number(),
  speaker: v.optional(id),
  speakerStatus: v.picklist(['known', 'unknown']),
  text: v.optional(v.pipe(v.string(), v.maxLength(2000))),
});
const GameSchema = v.looseObject({
  id,
  pillar: v.picklist(['solo', 'real']),
  mode: v.string(),
  regulation: v.looseObject({ roles: v.record(v.string(), v.number()) }),
  startedAt: v.number(),
  status: v.picklist(['playing', 'ended']),
});
export const GameExportSchema = v.object({
  format: v.literal(EXPORT_FORMAT),
  schemaVersion: v.literal(EXPORT_SCHEMA_VERSION),
  exportedAt: v.number(),
  game: GameSchema,
  players: v.pipe(v.array(PlayerSchema), v.maxLength(15)),
  facts: v.pipe(v.array(EntrySchema), v.maxLength(20_000)),
  utterances: v.pipe(v.array(UtteranceSchema), v.maxLength(20_000)),
});

export type ImportResult = { ok: true; gameId: GameId } | { ok: false; issues: string[] };

/** 読み込む。形が違えば何も入れずに、どこが違うかを返す。同じ ID があれば新しい ID にする。 */
export async function importGame(db: VillageLogDb, text: string, newId: () => string): Promise<ImportResult> {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, issues: ['JSON として読めない'] };
  }
  const r = v.safeParse(GameExportSchema, data);
  if (!r.success)
    return { ok: false, issues: r.issues.map((i) => `${v.getDotPath(i) ?? '(root)'}: ${i.message}`) };
  const x = r.output as unknown as GameExport;
  const exists = (await db.games.get(x.game.id)) !== undefined;
  const gid = (exists ? newId() : x.game.id) as GameId;
  // 発言の ID は全体で一意なので、新しいゲームの ID にしたときは付け直す（事実からの参照も）
  const uid = (u: string) => (exists ? `${gid}:${u}` : u);
  await db.transaction('rw', db.games, db.players, db.facts, db.utterances, async () => {
    await db.games.add({ ...x.game, id: gid });
    await db.players.bulkAdd(x.players.map((p) => ({ ...p, gameId: gid })));
    await db.facts.bulkAdd(
      x.facts.map((e) => ({
        ...e,
        ...(e.sourceUtteranceId !== undefined ? { sourceUtteranceId: uid(e.sourceUtteranceId) } : {}),
        gameId: gid,
        day: 'day' in e.fact ? e.fact.day : 0,
      })) as never,
    );
    await db.utterances.bulkAdd(x.utterances.map((u) => ({ ...u, id: uid(u.id), gameId: gid })));
  });
  return { ok: true, gameId: gid };
}
