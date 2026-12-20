import { invariant } from '../shared/assert';
import {
  isWolf,
  ROLES,
  type Knowledge,
  type NightAction,
  type PlayerId,
  type PrivateResult,
  type Regulation,
  type Role,
} from '../types';
import { derive, pick, shuffle, type RngFactory } from './rng';

/**
 * 配役と初日の夜（仕様 6.1・6.2、設計 4.2。GM-02）。秘匿情報（本当の役職・各人の知識・夜の行動）は
 * GM の状態として返し、公開する事実とは分ける（GAP-09）。
 */
export interface GmSecrets {
  /** 本当の役職。 */
  readonly roles: Readonly<Record<PlayerId, Role>>;
  /** 各プレイヤーが知っていること。 */
  readonly knowledge: Readonly<Record<PlayerId, Knowledge>>;
  /** 記録した夜の行動。 */
  readonly nightActions: readonly NightAction[];
}

export interface DealInput {
  /** 席順のプレイヤー。 */
  readonly players: readonly PlayerId[];
  readonly regulation: Regulation;
  readonly seed: number;
  readonly rng: RngFactory;
  /** あなた（役職を指定するとき）。 */
  readonly you?: PlayerId;
  /** あなたの役職の指定（練習。仕様 6.2）。 */
  readonly yourRole?: Role;
}

/** 役職を配る。同じシードなら同じ配役。 */
export function deal(input: DealInput): GmSecrets {
  const { players, regulation } = input;
  const pool = ROLES.flatMap((r) => Array<Role>(regulation.roles[r]).fill(r));
  invariant(pool.length === players.length, `役職の数（${pool.length}）と人数（${players.length}）が違う`);
  const rng = input.rng(derive(input.seed, 'deal'));
  const roles: Record<PlayerId, Role> = {};
  let rest = pool;
  let others = players;
  if (input.yourRole !== undefined) {
    invariant(
      input.you !== undefined && players.includes(input.you),
      '役職を指定するときは、あなたが参加者にいる',
    );
    const i = pool.indexOf(input.yourRole);
    invariant(i >= 0, `この村に ${input.yourRole} はいない`);
    roles[input.you] = input.yourRole;
    rest = [...pool.slice(0, i), ...pool.slice(i + 1)];
    others = players.filter((p) => p !== input.you);
  }
  const shuffled = shuffle(rng, rest);
  others.forEach((p, i) => (roles[p] = shuffled[i]!));
  return { roles, knowledge: initialKnowledge(players, roles), nightActions: [] };
}

/** 配役から各人の知識を作る（人狼は仲間を知る）。 */
export function initialKnowledge(
  players: readonly PlayerId[],
  roles: Readonly<Record<PlayerId, Role>>,
): Record<PlayerId, Knowledge> {
  const wolves = players.filter((p) => roles[p] === 'werewolf');
  const out: Record<PlayerId, Knowledge> = {};
  for (const p of players) {
    const role = roles[p]!;
    out[p] = {
      self: p,
      role,
      ...(role === 'werewolf' ? { wolfMates: wolves.filter((w) => w !== p) } : {}),
      privateResults: [],
    };
  }
  return out;
}

/** 本人だけが知る結果を足す。 */
export function withPrivateResults(
  secrets: GmSecrets,
  results: ReadonlyMap<PlayerId, readonly PrivateResult[]>,
): GmSecrets {
  if (results.size === 0) return secrets;
  const knowledge = { ...secrets.knowledge };
  for (const [p, rs] of results) {
    const k = knowledge[p];
    invariant(k, `知識のない人: ${p}`);
    knowledge[p] = { ...k, privateResults: [...k.privateResults, ...rs] };
  }
  return { ...secrets, knowledge };
}

/**
 * 初日の占い（random-white）。占い師に、自分以外の人狼でない人を1人、白として知らせる。
 * free は夜の行動として集め（RULE-02 の requiredNightActions）、none は何もしない。
 */
export function firstNightReveal(
  secrets: GmSecrets,
  regulation: Regulation,
  seed: number,
  rng: RngFactory,
): GmSecrets {
  if (regulation.firstNightSeer !== 'random-white') return secrets;
  const players = Object.keys(secrets.roles) as PlayerId[];
  const seer = players.find((p) => secrets.roles[p] === 'seer');
  if (seer === undefined) return secrets;
  const candidates = players.filter((p) => p !== seer && !isWolf(secrets.roles[p]!));
  if (candidates.length === 0) return secrets;
  const target = pick(rng(derive(seed, 'night0')), candidates);
  return withPrivateResults(
    secrets,
    new Map([[seer, [{ kind: 'divine', day: 1, by: seer, target, result: 'white' } as const]]]),
  );
}
