import { ROLES, totalPlayers, type Regulation } from '../types';

/** 推理エンジンが扱える最大の人数（仕様 5.4。15人村まで）。 */
export const MAX_PLAYERS = 15;
export const MIN_PLAYERS = 4;

/**
 * レギュレーションを検証し、誤りの一覧を返す（空なら正しい）。
 * 占い師・霊能者・騎士・狂人は各0〜1人（推理の列挙が「本物は1人」を前提にするため。設計 6.1）。
 */
export function validateRegulation(reg: Regulation, playerCount?: number): string[] {
  const errors: string[] = [];
  const total = totalPlayers(reg.roles);
  if (!reg.id) errors.push('id が空');
  if (!reg.name) errors.push('名前が空');
  for (const r of ROLES)
    if (!Number.isInteger(reg.roles[r]) || reg.roles[r] < 0)
      errors.push(`${r} の人数が不正: ${reg.roles[r]}`);
  if (total < MIN_PLAYERS || total > MAX_PLAYERS)
    errors.push(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人（${total}人）`);
  if (playerCount !== undefined && playerCount !== total)
    errors.push(`役職の合計（${total}）とプレイヤーの人数（${playerCount}）が違う`);
  if (reg.roles.werewolf < 1) errors.push('人狼が0人');
  if (reg.roles.werewolf * 2 >= total) errors.push('はじめから人狼が人間以上いる');
  for (const r of ['seer', 'medium', 'knight', 'madman'] as const)
    if (reg.roles[r] > 1) errors.push(`${r} は0〜1人（${reg.roles[r]}人）`);
  if (reg.firstNightSeer !== 'none' && reg.roles.seer === 0) errors.push('占い師がいないのに初日占いがある');
  return errors;
}

export function isValidRegulation(reg: Regulation, playerCount?: number): boolean {
  return validateRegulation(reg, playerCount).length === 0;
}
