/** 乱数（GM-01）。実装は cpu Worker と共有するため workers/rng にある（WRK-03）。 */
export { createRng } from '@workers/rng';

/** 新しいゲームのシード（端末の暗号用の乱数から。32bit）。 */
export function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}
