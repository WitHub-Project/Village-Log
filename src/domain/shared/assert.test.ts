import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { assertNever, invariant } from './assert';

describe('invariant', () => {
  it('条件が真なら何もしない', async () => {
    await fc.assert(
      fc.property(fc.anything().filter(Boolean), (v) => {
        invariant(v, 'x');
      }),
    );
  });
  it('条件が偽なら例外を投げる', () => {
    expect(() => invariant(0, 'だめ')).toThrow('だめ');
  });
});

describe('assertNever', () => {
  it('値を含めて例外を投げる', () => {
    expect(() => assertNever('x' as never)).toThrow('"x"');
  });
});
