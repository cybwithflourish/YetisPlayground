// SPDX-License-Identifier: GPL-3.0-only

/** The small test API that tests/*.test.ts import as '@yp/test'. Runs inside the test worker. */

export interface TestContext {
  network: 'testnet' | 'mainnet';
  packageId: string | null;
  objects: Record<string, string>;
  address: string | null;
  /** A Sui gRPC client for the active network. */
  client: unknown;
  /** Signs with the playground's active signer. The key never enters the worker. */
  signAndExecute: (transaction: unknown) => Promise<{ digest: string }>;
  log: (...values: unknown[]) => void;
}

type TestFn = (ctx: TestContext) => unknown | Promise<unknown>;

interface Registered { name: string; fn: TestFn; skip: boolean; only: boolean }

const registry: Registered[] = [];
const prefix: string[] = [];

export function describe(name: string, body: () => void) {
  prefix.push(name);
  try { body(); } finally { prefix.pop(); }
}

function register(name: string, fn: TestFn, flags: { skip?: boolean; only?: boolean } = {}) {
  registry.push({ name: [...prefix, name].join(' > '), fn, skip: Boolean(flags.skip), only: Boolean(flags.only) });
}

export const test = Object.assign((name: string, fn: TestFn) => register(name, fn), {
  skip: (name: string, fn: TestFn) => register(name, fn, { skip: true }),
  only: (name: string, fn: TestFn) => register(name, fn, { only: true }),
});
export const it = test;

/** Used by the worker: hands over the tests one file registered and clears the list. */
export function takeTests(): Registered[] {
  const list = registry.splice(0);
  return list.some((item) => item.only) ? list.filter((item) => item.only) : list;
}

function show(value: unknown): string {
  if (typeof value === 'bigint') return value.toString() + 'n';
  if (typeof value === 'string') return JSON.stringify(value);
  try {
    return JSON.stringify(value, (_key, item) => (typeof item === 'bigint' ? item.toString() + 'n' : item)) ?? String(value);
  } catch {
    return String(value);
  }
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (ArrayBuffer.isView(a) && ArrayBuffer.isView(b)) {
    const x = Array.from(a as unknown as ArrayLike<number>);
    const y = Array.from(b as unknown as ArrayLike<number>);
    return x.length === y.length && x.every((item, index) => item === y[index]);
  }
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  return ka.every((key) => deepEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}

function matchers(actual: unknown, negate: boolean) {
  const check = (pass: boolean, message: string) => {
    if (pass === negate) throw new Error((negate ? 'Expected not: ' : 'Expected: ') + message);
  };
  return {
    toBe: (expected: unknown) => check(Object.is(actual, expected), show(actual) + ' to be ' + show(expected)),
    toEqual: (expected: unknown) => check(deepEqual(actual, expected), show(actual) + ' to equal ' + show(expected)),
    toBeTruthy: () => check(Boolean(actual), show(actual) + ' to be truthy'),
    toBeFalsy: () => check(!actual, show(actual) + ' to be falsy'),
    toBeDefined: () => check(actual !== undefined, 'value to be defined'),
    toBeUndefined: () => check(actual === undefined, show(actual) + ' to be undefined'),
    toBeNull: () => check(actual === null, show(actual) + ' to be null'),
    toBeGreaterThan: (n: number | bigint) => check((actual as number) > n, show(actual) + ' > ' + show(n)),
    toBeGreaterThanOrEqual: (n: number | bigint) => check((actual as number) >= n, show(actual) + ' >= ' + show(n)),
    toBeLessThan: (n: number | bigint) => check((actual as number) < n, show(actual) + ' < ' + show(n)),
    toContain: (item: unknown) => check(typeof actual === 'string' ? actual.includes(String(item)) : Array.isArray(actual) && actual.some((x) => deepEqual(x, item)), show(actual) + ' to contain ' + show(item)),
    toMatch: (re: RegExp | string) => check(typeof actual === 'string' && (typeof re === 'string' ? actual.includes(re) : re.test(actual)), show(actual) + ' to match ' + String(re)),
    toHaveLength: (n: number) => check((actual as { length?: number })?.length === n, show(actual) + ' to have length ' + n),
    toThrow: (match?: string | RegExp) => {
      let threw = false;
      let message = '';
      try { (actual as () => unknown)(); } catch (error) { threw = true; message = error instanceof Error ? error.message : String(error); }
      const ok = threw && (!match || (typeof match === 'string' ? message.includes(match) : match.test(message)));
      check(ok, 'function to throw' + (match ? ' ' + String(match) : '') + (threw ? ' (threw "' + message + '")' : ''));
    },
  };
}

export function expect(actual: unknown) {
  return Object.assign(matchers(actual, false), {
    not: matchers(actual, true),
    rejects: {
      toThrow: async (match?: string | RegExp) => {
        try { await (actual as Promise<unknown>); } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (!match || (typeof match === 'string' ? message.includes(match) : match.test(message))) return;
          throw new Error('Expected rejection matching ' + String(match) + ', got "' + message + '"');
        }
        throw new Error('Expected the promise to reject');
      },
    },
  });
}
