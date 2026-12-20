/** 到達しないはずの分岐（switch の網羅漏れを型で検出する）。 */
export function assertNever(value: never, message = '想定していない値'): never {
  throw new Error(`${message}: ${JSON.stringify(value)}`);
}

/** 条件が成り立たなければ例外にする。成り立てば型を絞る。 */
export function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
