import { append, buildBoard, type Board, type FactLog } from '../board';
import { playerId, roleCounts, type Fact, type PlayerId, type Regulation, type Role } from '../types';

/** テスト用: 名前の一覧から PlayerId を作る。 */
export function ids(...names: string[]): PlayerId[] {
  return names.map(playerId);
}

/** テスト用: 事実を順に確定で足したログ。 */
export function logOf(facts: readonly Fact[]): FactLog {
  return facts.reduce<FactLog>((log, f, i) => append(log, f, { at: i }).log, []);
}

/** テスト用: 事実から盤面を作る。 */
export function boardOf(players: readonly PlayerId[], facts: readonly Fact[]): Board {
  return buildBoard(players, logOf(facts));
}

/** テスト用: 役職数からレギュレーションを作る。 */
export function regulationOf(
  roles: Partial<Record<Role, number>>,
  patch: Partial<Regulation> = {},
): Regulation {
  return {
    id: 'test',
    name: 'テスト',
    roles: roleCounts(roles),
    firstNightSeer: 'none',
    firstNightAttack: false,
    consecutiveGuard: false,
    villagersNeverLie: true,
    runoffTie: 'none',
    ...patch,
  };
}

/** テスト用: A〜O の15人。 */
export const P = Object.fromEntries('ABCDEFGHIJKLMNO'.split('').map((c) => [c, playerId(c)])) as Record<
  'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J' | 'K' | 'L' | 'M' | 'N' | 'O',
  PlayerId
>;

/** テスト用: 先頭から n 人。 */
export function firstPlayers(n: number): PlayerId[] {
  return Object.values(P).slice(0, n);
}
