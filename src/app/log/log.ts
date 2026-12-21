import { ROLE_LABELS, factId, type Fact, type FactEntry, type GameId, type PlayerId } from '@domain/types';
import { reassignUtterance, retractedIds } from '@domain/board/log';
import { closeRealPlay } from '../real/play';
import { loadSavedGame, recordFacts, setFactStatus } from '@storage/games';
import type { VillageLogDb } from '@storage/schema';
import { appDb } from '../shell';

/**
 * ログの画面（UI-08。仕様 4.2）。発言を `[日目・時刻] 名前：発言` で並べ、発言から作った事実をタグにする。
 * タグの削除は事実を却下（rejected）に、対象の付け替えは元を却下して対象だけ変えた事実を足す。
 * タグを直せるのはリアルの村だけ。ソロは GM の進行の状態と食い違わないよう、見るだけにする。
 */
export interface LogTag {
  readonly factId: string;
  readonly label: string;
  /** 対象を付け替えられるか（疑い・投票の宣言・結果など、相手のある事実）。 */
  readonly retargetable: boolean;
  readonly target?: string;
  readonly pending: boolean;
}

export interface LogItem {
  readonly id: string;
  readonly day: number;
  readonly time: string;
  readonly speaker?: string;
  readonly name: string;
  readonly text: string;
  readonly tags: readonly LogTag[];
}

export interface GameLog {
  readonly pillar: 'solo' | 'real';
  readonly editable: boolean;
  readonly players: readonly { readonly id: string; readonly name: string }[];
  readonly items: readonly LogItem[];
}

const COLOR = { white: '白', black: '黒' } as const;
const RELATION = {
  suspect: 'を疑う',
  defend: 'を庇う',
  agree: 'に同意',
  object: 'に反論',
  question: 'に質問',
  answer: 'に回答',
} as const;

/** タグの文言（定型）。発言から作らない事実（段階・死亡・取り消し・発言の記録）は undefined。 */
export function tagLabel(f: Fact, nameOf: (p: PlayerId) => string): string | undefined {
  switch (f.kind) {
    case 'co':
      return `${ROLE_LABELS[f.role]}CO`;
    case 'coWithdraw':
      return 'CO 取り下げ';
    case 'nonCo':
      return '非CO';
    case 'divine':
      return `占い: ${nameOf(f.target)} ${COLOR[f.result]}`;
    case 'medium':
      return `霊能: ${nameOf(f.target)} ${COLOR[f.result]}`;
    case 'guardClaim':
      return `護衛: ${nameOf(f.target)}`;
    case 'voteDeclare':
      return `投票宣言: ${nameOf(f.target)}`;
    case 'relation':
      return `${nameOf(f.to)}${RELATION[f.type]}`;
    default:
      return undefined;
  }
}

const targetOf = (f: Fact): PlayerId | undefined =>
  f.kind === 'relation' ? f.to : 'target' in f && f.kind !== 'vote' ? f.target : undefined;

function withTarget(f: Fact, to: PlayerId): Fact {
  if (f.kind === 'relation') return { ...f, to };
  if ('target' in f) return { ...f, target: to };
  return f;
}

const pad = (n: number) => String(n).padStart(2, '0');
const timeOf = (at: number) => {
  const d = new Date(at);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export async function loadLog(gameId: string, db?: VillageLogDb): Promise<GameLog | undefined> {
  const d = db ?? (await appDb());
  const id = gameId as GameId;
  const saved = await loadSavedGame(d, id);
  if (!saved) return undefined;
  const players = [...saved.players].sort((a, b) => (a.seat ?? 0) - (b.seat ?? 0));
  const nameOf = (p: PlayerId) => players.find((x) => x.id === p)?.name ?? String(p);
  const utterances = await d.utterances.where('gameId').equals(id).toArray();
  const bySource = new Map<string, FactEntry[]>();
  const gone = retractedIds(saved.log);
  for (const e of saved.log) {
    if (!e.sourceUtteranceId || e.status === 'rejected' || gone.has(e.id)) continue;
    bySource.set(e.sourceUtteranceId, [...(bySource.get(e.sourceUtteranceId) ?? []), e]);
  }
  const items = utterances
    .sort((a, b) => a.at - b.at)
    .map((u): LogItem => ({
      id: u.id,
      day: u.day,
      time: timeOf(u.at),
      ...(u.speaker ? { speaker: u.speaker } : {}),
      name: u.speaker ? nameOf(u.speaker) : '話者未定',
      text: u.text ?? '',
      tags: (bySource.get(u.id) ?? []).flatMap((e): LogTag[] => {
        const label = tagLabel(e.fact, nameOf);
        if (!label) return [];
        const t = targetOf(e.fact);
        return [
          {
            factId: e.id,
            label,
            retargetable: t !== undefined,
            ...(t ? { target: t } : {}),
            pending: e.status === 'pending',
          },
        ];
      }),
    }));
  return {
    pillar: saved.game.pillar,
    editable: saved.game.pillar === 'real',
    players: players.map((p) => ({ id: p.id, name: p.name })),
    items,
  };
}

/** タグを消す（事実を却下にする）。 */
export async function removeTag(gameId: string, fact: string, db?: VillageLogDb): Promise<void> {
  await setFactStatus(db ?? (await appDb()), gameId as GameId, factId(fact), 'rejected');
  closeRealPlay();
}

/**
 * 発言の話者を付け替える（取り消し＋新しい話者の事実。REAL-08・仕様 4.1）。
 * 話者未定の発言は話者だけを決める（事実は、プレイ画面で席をタップしたときに作る）。
 */
export async function reassignSpeaker(
  gameId: string,
  utteranceId: string,
  to: string,
  now: number,
  db?: VillageLogDb,
): Promise<void> {
  const d = db ?? (await appDb());
  const id = gameId as GameId;
  const saved = await loadSavedGame(d, id);
  if (!saved) return;
  const r = reassignUtterance(saved.log, utteranceId, to as PlayerId, now);
  if (r.entries.length) await recordFacts(d, id, r.entries);
  await d.utterances.update(utteranceId, { speaker: to as PlayerId, speakerStatus: 'known' });
  // 開いたままのプレイ画面は、次に開くときに保存から作り直す
  closeRealPlay();
}

/** タグの対象を付け替える（元を却下し、対象だけ変えた事実を確定で足す）。 */
export async function retargetTag(
  gameId: string,
  fact: string,
  to: string,
  now: number,
  db?: VillageLogDb,
): Promise<void> {
  const d = db ?? (await appDb());
  const id = gameId as GameId;
  const saved = await loadSavedGame(d, id);
  const old = saved?.log.find((e) => e.id === fact);
  if (!old || targetOf(old.fact) === undefined) throw new Error(`付け替えられない: ${fact}`);
  await setFactStatus(d, id, old.id, 'rejected');
  await recordFacts(d, id, [
    {
      id: factId(`${fact}~${to}~${now}`),
      at: now,
      fact: withTarget(old.fact, to as PlayerId),
      status: 'confirmed',
      ...(old.sourceUtteranceId ? { sourceUtteranceId: old.sourceUtteranceId } : {}),
      confidence: 1,
    },
  ]);
  closeRealPlay();
}
