import type {
  Character,
  CharactersContent,
  PersonalityParams,
  RegulationPreset,
  RegulationsContent,
} from '@domain/content/types';
import type { CpuProfile } from '@domain/cpu';
import { DIFFICULTIES, type Difficulty } from '@domain/content/names';
import { shuffle } from '@domain/gm/rng';
import { validateRegulation } from '@domain/rules/regulation';
import { ROLE_LABELS, ROLES, totalPlayers, type Regulation, type Role, type RoleCounts } from '@domain/types';
import { createRng } from '@workers/rng';

/** CPU の席ごとのプロフィール。副題は、同じ性格のキャラの話し方を変えるのに使う（ADR 0037）。 */
export function profileOf(c: Character, personalities: readonly PersonalityParams[]): CpuProfile {
  return {
    personality: c.personality,
    params: personalities.find((p) => p.id === c.personality) ?? personalities[0]!,
    gender: c.gender,
    subtitle: c.subtitle,
  };
}

/**
 * ソロの設定（UI-04。仕様 6.2）。画面の選択から、始めるゲームの設定を作る。
 * 読み上げは Phase 3 まで出さない。
 */
export type SoloMode = 'battle' | 'practice';
export const ROUNDS_MIN = 3;
export const ROUNDS_MAX = 8;
export const MANUAL = 'manual';
/** ニックネームの長さの上限。 */
export const NICKNAME_MAX = 10;

export interface SoloChoice {
  /** プリセットの id か、手動（MANUAL）。 */
  readonly regulationId: string;
  /** 手動のときの役職の人数。 */
  readonly roles?: RoleCounts;
  readonly yourRole: Role | 'auto';
  readonly difficulty: Difficulty;
  readonly rounds: number;
  readonly mode: SoloMode;
  /** CPU のキャラクター（おまかせか、id の一覧）。 */
  readonly cpu: 'auto' | readonly string[];
  /** あなたのニックネーム（空なら「あなた」）。 */
  readonly nickname?: string;
}

export interface SoloOptions {
  readonly presets: readonly RegulationPreset[];
  readonly characters: readonly Character[];
  readonly defaults: SoloChoice;
}

/** 選べるもの（ソロで使えるプリセットだけ）と初期値（仕様 6.2）。 */
export function soloOptions(regs: RegulationsContent, chars: CharactersContent): SoloOptions {
  const presets = regs.presets.filter((p) => p.solo);
  const def = presets.find((p) => p.id === regs.defaultId) ?? presets[0];
  if (!def) throw new Error('ソロで使えるプリセットがない');
  return {
    presets,
    characters: chars.characters,
    defaults: {
      regulationId: def.id,
      roles: def.roles,
      yourRole: 'auto',
      difficulty: 'easy',
      rounds: 5,
      mode: 'battle',
      cpu: 'auto',
      nickname: '',
    },
  };
}

/** 選択からレギュレーションを作る（手動は初期値のプリセットの規則に人数を入れたもの）。 */
export function regulationOf(choice: SoloChoice, opts: SoloOptions): Regulation | undefined {
  if (choice.regulationId !== MANUAL) return opts.presets.find((p) => p.id === choice.regulationId);
  const base = opts.presets.find((p) => p.id === opts.defaults.regulationId);
  if (!base || !choice.roles) return undefined;
  const n = totalPlayers(choice.roles);
  return {
    id: MANUAL,
    name: `${n}人村（手動）`,
    roles: choice.roles,
    firstNightSeer: choice.roles.seer > 0 ? base.firstNightSeer : 'none',
    firstNightAttack: base.firstNightAttack,
    consecutiveGuard: base.consecutiveGuard,
    runoffTie: base.runoffTie,
    villagersNeverLie: base.villagersNeverLie,
  };
}

export interface PendingSoloGame {
  readonly id: string;
  readonly regulation: Regulation;
  readonly difficulty: Difficulty;
  readonly rounds: number;
  readonly mode: SoloMode;
  readonly yourRole?: Role;
  /** CPU のキャラクターの id（席順。あなたの次から）。 */
  readonly characters: readonly string[];
  /** あなたのニックネーム（なければ「あなた」）。 */
  readonly nickname?: string;
  readonly seed: number;
  /** CPU のセリフの間（ミリ秒。既定は pace.ts の LINE_INTERVAL_MS。画面テストで縮める）。 */
  readonly lineIntervalMs?: number;
  /** 開いたときから議論を自動で進めるか（既定 false。画面テストで変える。ADR 0029）。 */
  readonly autoTalk?: boolean;
}

export type PrepareResult =
  | { readonly ok: true; readonly game: PendingSoloGame }
  | { readonly ok: false; readonly errors: readonly string[] };

/** 選択を確かめ、始めるゲームの設定にする。誤りは画面に出す文。 */
export function prepareSoloGame(
  choice: SoloChoice,
  opts: SoloOptions,
  id: string,
  seed: number,
): PrepareResult {
  const errors: string[] = [];
  const reg = regulationOf(choice, opts);
  if (!reg) return { ok: false, errors: ['役職の構成を選んでください'] };
  const n = totalPlayers(reg.roles);
  const regErrors = validateRegulation(reg);
  if (regErrors.length > 0) errors.push(...regErrors.map(regulationMessage));
  if (n - 1 > opts.characters.length)
    errors.push(`CPU は${opts.characters.length}人まで（${n}人村は選べません）`);
  if (choice.yourRole !== 'auto' && reg.roles[choice.yourRole] < 1)
    errors.push('指定した役職がこの構成にありません');
  if (!DIFFICULTIES.includes(choice.difficulty)) errors.push('難易度が不正です');
  if (!Number.isInteger(choice.rounds) || choice.rounds < ROUNDS_MIN || choice.rounds > ROUNDS_MAX)
    errors.push(`議論は${ROUNDS_MIN}〜${ROUNDS_MAX}ラウンドです`);
  const nickname = (choice.nickname ?? '').trim();
  if ([...nickname].length > NICKNAME_MAX) errors.push(`ニックネームは${NICKNAME_MAX}文字までです`);
  if (opts.characters.some((c) => c.name === nickname))
    errors.push('ニックネームは CPU のキャラクターと違う名前にしてください');
  let characters: readonly string[];
  if (choice.cpu === 'auto') {
    characters = shuffle(
      createRng(seed ^ 0x5eed),
      opts.characters.map((c) => c.id),
    ).slice(0, n - 1);
  } else {
    const known = new Set(opts.characters.map((c) => c.id));
    if (new Set(choice.cpu).size !== choice.cpu.length || choice.cpu.some((c) => !known.has(c)))
      errors.push('CPU のキャラクターが不正です');
    else if (choice.cpu.length !== n - 1)
      errors.push(`CPU を${n - 1}人選んでください（いま${choice.cpu.length}人）`);
    characters = choice.cpu;
  }
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    game: {
      id,
      regulation: reg,
      difficulty: choice.difficulty,
      rounds: choice.rounds,
      mode: choice.mode,
      ...(choice.yourRole !== 'auto' ? { yourRole: choice.yourRole } : {}),
      characters,
      ...(nickname ? { nickname } : {}),
      seed,
    },
  };
}

/** 構成の誤り（domain の文）を画面の文にする。 */
function regulationMessage(e: string): string {
  if (e.startsWith('人数は')) return e.replace(/（\d+人）$/, '');
  if (e === '人狼が0人') return '人狼を1人以上にしてください';
  if (e === 'はじめから人狼が人間以上いる') return '人狼が多すぎます（人間より少なくしてください）';
  const one = /^(\w+) は0〜1人/.exec(e);
  if (one) return `${roleLabel(one[1] as Role)}は0〜1人です`;
  return e;
}

export const roleLabel = (r: Role) => ROLE_LABELS[r];
export const SOLO_ROLES = ROLES;
