import type { RegulationPreset, RegulationsContent, TableShape } from '@domain/content';
import { validateRegulation } from '@domain/rules/regulation';
import { layoutSeats, MAX_SEATS } from '@domain/seating/seating';
import {
  ROLE_LABELS,
  ROLES,
  totalPlayers,
  type FirstNightSeer,
  type Knowledge,
  type PlayerId,
  type Regulation,
  type Role,
  type RoleCounts,
} from '@domain/types';

/**
 * リアルの村の設定（REAL-03。仕様 2.3・4.1・8、F-01〜F-03）。
 * 座席は自分（記録係なら最初の人）から時計回りに登録する。支援モードでは席1があなたで、いつも手前（先頭）に置く。
 * 名前は書かなくてもよく、書かない席は番号を名前にする。席を動かすと、番号も名前も人と一緒に動く（UX-16。ADR 0027）。
 * 自分の役職と私的情報（人狼の仲間）はゲームに持たせ、画面では役職名を出さず★で示す（仕様 2.3）。
 */
export type RealMode = 'assist' | 'recorder';
export const MANUAL = 'manual';

export interface RealSeatInput {
  /** 空なら番号で呼ぶ。 */
  readonly name: string;
  readonly reading?: string;
  /** 席の番号（1 から）。並び順とは別に持ち、席を動かしても変わらない。前の版の保存にはない。 */
  readonly no?: number;
}

export interface RealChoice {
  readonly regulationId: string;
  readonly roles?: RoleCounts;
  readonly firstNightSeer: FirstNightSeer;
  readonly firstNightAttack: boolean;
  readonly consecutiveGuard: boolean;
  readonly seats: readonly RealSeatInput[];
  readonly tableShape: TableShape;
  readonly mode: RealMode;
  /** 支援モードのときのあなたの役職。 */
  readonly yourRole?: Role;
  /** 人狼のときの仲間（seats の並びの位置。0 始まり）。 */
  readonly mates?: readonly number[];
}

export interface RealOptions {
  readonly presets: readonly RegulationPreset[];
  readonly defaults: RealChoice;
}

export function realOptions(regs: RegulationsContent): RealOptions {
  const def = regs.presets.find((p) => p.id === regs.defaultId) ?? regs.presets[0];
  if (!def) throw new Error('プリセットがない');
  return {
    presets: regs.presets,
    defaults: {
      regulationId: def.id,
      roles: def.roles,
      firstNightSeer: def.firstNightSeer,
      firstNightAttack: def.firstNightAttack,
      consecutiveGuard: def.consecutiveGuard,
      seats: resizeSeats([], totalPlayers(def.roles)),
      tableShape: 'round',
      mode: 'assist',
    },
  };
}

type NumberedSeat = RealSeatInput & { readonly no: number };

/** 番号のそろった席（番号のない前の版の保存や、番号の重なりは、並び順で付け直す）。 */
export function numberedSeats(seats: readonly RealSeatInput[]): NumberedSeat[] {
  const ok = new Set(seats.map((s) => s.no).filter((no) => no && no <= seats.length)).size === seats.length;
  return seats.map((s, i) => ({ ...s, no: ok ? s.no! : i + 1 }));
}

/** 構成を変えたら席の数を合わせる（番号の大きい席から外し、入れた名前と並びは残す）。 */
export function resizeSeats(seats: readonly RealSeatInput[], n: number): RealSeatInput[] {
  const kept = numberedSeats(seats).filter((s) => s.no <= n);
  return [
    ...kept,
    ...Array.from({ length: n - kept.length }, (_, i) => ({ name: '', no: kept.length + i + 1 })),
  ];
}

/** 席を入れ替え、人狼の仲間（並びの位置）も同じ人のままにする。 */
function reseat(choice: RealChoice, seats: readonly RealSeatInput[]): RealChoice {
  if (!choice.mates) return { ...choice, seats };
  const old = numberedSeats(choice.seats);
  const mates = choice.mates.map((m) => seats.findIndex((s) => s.no === old[m]?.no)).filter((i) => i >= 0);
  return { ...choice, seats, mates };
}

/** 支援モードでは、あなた（席1）を手前（先頭）に回す。 */
function youFirst(mode: RealMode, seats: readonly NumberedSeat[]): NumberedSeat[] {
  const at = mode === 'assist' ? seats.findIndex((s) => s.no === 1) : 0;
  return [...seats.slice(at), ...seats.slice(0, at)];
}

/** 人数を合わせた設定（仲間は同じ人のまま）。 */
export const resizeChoice = (choice: RealChoice, n: number): RealChoice =>
  reseat(choice, resizeSeats(choice.seats, n));

/** 利用モードを変える。 */
export const changeMode = (choice: RealChoice, mode: RealMode): RealChoice => ({
  ...reseat(choice, youFirst(mode, numberedSeats(choice.seats))),
  mode,
});

/** 並びの from の席を抜いて to に入れた並び（間の人は1つずつずれる）。 */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const out = items.filter((_, i) => i !== from);
  out.splice(to, 0, items[from]!);
  return out;
}

/** 席を動かす。支援モードであなたを動かしたら、手前のあなたから見た並びに回す。 */
export const moveSeat = (choice: RealChoice, from: number, to: number): RealChoice =>
  reseat(choice, youFirst(choice.mode, moveItem(numberedSeats(choice.seats), from, to)));

/** 名前か読みを書いた席があるか。 */
export const hasNames = (choice: RealChoice): boolean =>
  choice.seats.some((s) => s.name.trim() !== '' || Boolean(s.reading?.trim()));

/** 全部の席の名前と読みを消す。番号・並び・仲間はそのまま（UX-17。ADR 0028）。 */
export const clearNames = (choice: RealChoice): RealChoice => ({
  ...choice,
  seats: numberedSeats(choice.seats).map(({ no }) => ({ name: '', no })),
});

/** 消す前の名前と読みを、同じ番号の席に戻す（消した後に席を動かしていてもよい）。 */
export function restoreNames(choice: RealChoice, before: readonly RealSeatInput[]): RealChoice {
  const byNo = new Map(numberedSeats(before).map((s) => [s.no, s]));
  return { ...choice, seats: numberedSeats(choice.seats).map((s) => byNo.get(s.no) ?? s) };
}

/** 席の名前（書かなければ番号）。 */
export const seatName = (s: RealSeatInput, i: number): string => s.name.trim() || String(s.no ?? i + 1);

export function regulationOf(choice: RealChoice, opts: RealOptions): Regulation | undefined {
  const preset = opts.presets.find((p) => p.id === choice.regulationId);
  const roles = choice.regulationId === MANUAL ? choice.roles : preset?.roles;
  if (!roles) return undefined;
  const n = totalPlayers(roles);
  return {
    id: preset?.id ?? MANUAL,
    name: preset?.name ?? `${n}人村（手動）`,
    roles,
    firstNightSeer: roles.seer > 0 ? choice.firstNightSeer : 'none',
    firstNightAttack: choice.firstNightAttack,
    consecutiveGuard: choice.consecutiveGuard,
    runoffTie: preset?.runoffTie ?? 'none',
    villagersNeverLie: preset?.villagersNeverLie ?? true,
  };
}

export interface PreparedRealGame {
  readonly regulation: Regulation;
  readonly players: readonly {
    readonly id: PlayerId;
    readonly name: string;
    readonly reading?: string;
    readonly seat: number;
  }[];
  readonly you?: PlayerId;
  readonly tableShape: TableShape;
  readonly mode: RealMode;
  /** あなたの知識（記録係は空）。 */
  readonly knowledge: Knowledge;
}

export type RealPrepareResult =
  | { readonly ok: true; readonly game: PreparedRealGame }
  | { readonly ok: false; readonly errors: readonly string[] };

const pid = (i: number) => `p${i + 1}` as PlayerId;

export function prepareRealGame(choice: RealChoice, opts: RealOptions): RealPrepareResult {
  const reg = regulationOf(choice, opts);
  if (!reg) return { ok: false, errors: ['役職の構成を選んでください'] };
  const errors: string[] = [];
  const n = totalPlayers(reg.roles);
  for (const e of validateRegulation(reg)) errors.push(`構成: ${e}`);
  if (n > MAX_SEATS) errors.push(`席は${MAX_SEATS}席までです`);
  if (choice.seats.length !== n) errors.push(`席を${n}席登録してください（いま${choice.seats.length}席）`);
  const names = choice.seats.map(seatName);
  const dup = names.filter((x, i) => names.indexOf(x) !== i);
  if (dup.length) errors.push(`名前が重なっています: ${[...new Set(dup)].join('・')}`);

  let knowledge: Knowledge = { privateResults: [] };
  let you: PlayerId | undefined;
  if (choice.mode === 'assist') {
    you = pid(0);
    const role = choice.yourRole;
    if (!role) errors.push('あなたの役職を選んでください');
    else if (reg.roles[role] < 1) errors.push('あなたの役職がこの構成にありません');
    else {
      const mates = role === 'werewolf' ? (choice.mates ?? []) : [];
      if (role === 'werewolf') {
        if (mates.length !== reg.roles.werewolf - 1)
          errors.push(`人狼の仲間を${reg.roles.werewolf - 1}人選んでください`);
        if (mates.some((m) => m <= 0 || m >= n)) errors.push('仲間はあなた以外の席から選んでください');
      }
      knowledge = {
        self: you,
        role,
        ...(role === 'werewolf' ? { wolfMates: mates.map(pid) } : {}),
        privateResults: [],
      };
    }
  }
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    game: {
      regulation: reg,
      players: choice.seats.map((s, i) => ({
        id: pid(i),
        name: names[i]!,
        ...(s.reading?.trim() ? { reading: s.reading.trim() } : {}),
        seat: i,
      })),
      ...(you ? { you } : {}),
      tableShape: choice.tableShape,
      mode: choice.mode,
      knowledge,
    },
  };
}

export const roleLabel = (r: Role) => ROLE_LABELS[r];
export const REAL_ROLES = ROLES;

/** 座席の位置（-1〜1。先頭が下の中央で、そこから時計回り）。画面の座席の図に使う。 */
export function seatPositions(n: number, shape: TableShape): { readonly x: number; readonly y: number }[] {
  if (n < 1) return [];
  return layoutSeats(
    Array.from({ length: Math.min(n, MAX_SEATS) }, (_, i) => pid(i)),
    shape,
  ).map((s) => ({ x: s.x, y: s.y }));
}
