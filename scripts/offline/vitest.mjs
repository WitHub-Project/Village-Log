/** vitest のうち、このリポジトリの単体テストが使う範囲だけの写し（test.mjs から使う）。 */
import { isDeepStrictEqual } from 'node:util';

/** @type {string[]} */
const path = [];
/** @type {{ name: string, body: () => unknown }[]} */
const queue = [];

/** @param {(name: string, body: (...args: any[]) => unknown) => void} one */
const each =
  (one) =>
  (/** @type {readonly unknown[]} */ rows) =>
  (/** @type {string} */ name, /** @type {(...args: any[]) => unknown} */ body) => {
    for (const row of rows)
      one(`${name} ${JSON.stringify(row)}`, () => body(...(Array.isArray(row) ? row : [row])));
  };

/** @param {string} name @param {() => unknown} body */
export function describe(name, body) {
  path.push(name);
  body();
  path.pop();
}
describe.each = each(describe);

/** @param {string} name @param {() => unknown} body */
export function it(name, body) {
  queue.push({ name: [...path, name].join(' > '), body });
}
it.each = each(it);
it.skip = () => {};
export const test = it;

const matcher = Symbol('matcher');
const plain = (/** @type {any} */ v) =>
  v !== null && typeof v === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(v));
const keysOf = (/** @type {any} */ v) => Object.keys(v).filter((k) => v[k] !== undefined);

/**
 * @param {any} a
 * @param {any} b
 * @param {boolean} partial 期待した項目だけを比べる（toMatchObject）
 * @returns {boolean}
 */
function same(a, b, partial = false) {
  if (b?.[matcher]) return b[matcher](a);
  if (Array.isArray(b))
    return Array.isArray(a) && a.length === b.length && b.every((x, i) => same(a[i], x, partial));
  if (!plain(b)) return isDeepStrictEqual(a, b);
  if (a === null || typeof a !== 'object') return false;
  const keys = partial ? Object.keys(b) : keysOf(b);
  return (partial || keysOf(a).length === keys.length) && keys.every((k) => same(a[k], b[k], partial));
}

/** @type {Record<string, (actual: any, ...expected: any[]) => boolean>} */
const matchers = {
  toBe: (a, b) => Object.is(a, b),
  toEqual: (a, b) => same(a, b),
  toStrictEqual: (a, b) => same(a, b),
  toMatchObject: (a, b) => same(a, b, true),
  toHaveLength: (a, n) => a.length === n,
  toContain: (a, x) => (typeof a === 'string' ? a.includes(x) : [...a].includes(x)),
  toContainEqual: (a, x) => [...(a ?? [])].some((y) => same(y, x)),
  toBeNull: (a) => a === null,
  toBeNaN: (a) => Number.isNaN(a),
  toBeUndefined: (a) => a === undefined,
  toBeDefined: (a) => a !== undefined,
  toBeTruthy: (a) => Boolean(a),
  toBeFalsy: (a) => !a,
  toBeGreaterThan: (a, b) => a > b,
  toBeGreaterThanOrEqual: (a, b) => a >= b,
  toBeLessThan: (a, b) => a < b,
  toBeLessThanOrEqual: (a, b) => a <= b,
  toBeCloseTo: (a, b, digits = 2) => Math.abs(a - b) < 10 ** -digits / 2,
  toBeInstanceOf: (a, c) => a instanceof c,
  toHaveProperty: (a, k) => k in a,
  toMatch: (a, r) => (typeof r === 'string' ? a.includes(r) : r.test(a)),
  toThrow: (f, m) => {
    try {
      f();
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      return m === undefined || (m instanceof RegExp ? m.test(text) : text.includes(String(m)));
    }
    return false;
  },
};

const show = (/** @type {unknown} */ v) => (JSON.stringify(v) ?? String(v)).slice(0, 500);

/** @param {unknown} actual @param {string} [message] */
export function expect(actual, message) {
  const make = (/** @type {boolean} */ negated) =>
    Object.fromEntries(
      Object.entries(matchers).map(([name, check]) => [
        name,
        (/** @type {any[]} */ ...expected) => {
          if (check(actual, ...expected) !== negated) return;
          const wanted = `${negated ? 'not ' : ''}${name} ${expected.map(show).join(', ')}`;
          throw new Error(`${message ? `${message}: ` : ''}${show(actual)} が ${wanted} でない`);
        },
      ]),
    );
  return { ...make(false), not: make(true) };
}
expect.objectContaining = (/** @type {object} */ o) => ({
  [matcher]: (/** @type {any} */ a) => same(a, o, true),
});
expect.arrayContaining = (/** @type {readonly unknown[]} */ o) => ({
  [matcher]: (/** @type {readonly unknown[]} */ a) => o.every((x) => a.some((y) => same(y, x))),
});
expect.stringContaining = (/** @type {string} */ s) => ({
  [matcher]: (/** @type {string} */ a) => a.includes(s),
});
expect.any = (/** @type {{ name: string }} */ c) => ({
  [matcher]: (/** @type {unknown} */ a) =>
    typeof a === c.name.toLowerCase() || (typeof c === 'function' && a instanceof c),
});

expect.closeTo = (/** @type {number} */ n, digits = 2) => ({
  [matcher]: (/** @type {number} */ a) => Math.abs(a - n) < 10 ** -digits / 2,
});

/** 集めたテストを順に動かす。 */
export async function run() {
  let pass = 0;
  /** @type {{ name: string, message: string }[]} */
  const failures = [];
  for (const { name, body } of queue)
    try {
      await body();
      pass++;
    } catch (e) {
      failures.push({ name, message: e instanceof Error ? e.message.slice(0, 900) : String(e) });
    }
  return { pass, failures };
}
