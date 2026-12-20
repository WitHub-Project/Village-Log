declare const brand: unique symbol;
/** 同じ string でも取り違えないための型の印（実行時には何もしない）。 */
export type Brand<T, B extends string> = T & { readonly [brand]: B };

export type PlayerId = Brand<string, 'PlayerId'>;
export type FactId = Brand<string, 'FactId'>;
export type GameId = Brand<string, 'GameId'>;

export const playerId = (s: string): PlayerId => s as PlayerId;
export const factId = (s: string): FactId => s as FactId;
export const gameId = (s: string): GameId => s as GameId;
