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
 * 座席は自分（記録係なら最初の人）から時計回りに登録する。支援モードでは席1があなた。
 * 自分の役職と私的情報（人狼の仲間）はゲームに持たせ、画面では役職名を出さず★で示す（仕様 2.3）。
 */
export type RealMode = 'assist' | 'recorder';
export const MANUAL = 'manual';

export interface RealSeatInput {
  readonly name: string;
  readonly reading?: string;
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
  /** 人狼のときの仲間（席の番号。0 始まり）。 */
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
      seats: Array.from({ length: totalPlayers(def.roles) }, () => ({ name: '' })),
      tableShape: 'round',
      mode: 'assist',
    },
  };
}

/** 構成を変えたら席の数を合わせる（入れた名前は前から残す）。 */
export function resizeSeats(seats: readonly RealSeatInput[], n: number): RealSeatInput[] {
  return Array.from({ length: n }, (_, i) => seats[i] ?? { name: '' });
}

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
  const names = choice.seats.map((s) => s.name.trim());
  names.forEach((name, i) => {
    if (!name) errors.push(`席${i + 1}の名前を入れてください`);
  });
  const dup = names.filter((x, i) => x && names.indexOf(x) !== i);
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
        name: s.name.trim(),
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

/** 座席の位置（-1〜1。席1があなたで下の中央から時計回り）。画面の座席の図に使う。 */
export function seatPositions(n: number, shape: TableShape): { readonly x: number; readonly y: number }[] {
  if (n < 1) return [];
  return layoutSeats(
    Array.from({ length: Math.min(n, MAX_SEATS) }, (_, i) => pid(i)),
    shape,
  ).map((s) => ({ x: s.x, y: s.y }));
}
