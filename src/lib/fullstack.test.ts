// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { transform } from 'sucrase';
import {
  GraphError,
  buildModuleGraph,
  editorLanguage,
  envModuleSource,
  frontendEntry,
  generateBindings,
  importSpecifiers,
  isFullStack,
  matchApiRoute,
  moveOnlyFiles,
  namedObjects,
  readStoredEnv,
  rewriteSpecifiers,
  summarizeTsTests,
  tsTestFiles,
  writeStoredEnv,
} from './fullstack';
import type { MoveModuleView } from './interact';
import { templates } from './templates';

const strip = (path: string, source: string) => transform(source, { transforms: path.endsWith('x') ? ['typescript', 'jsx'] : ['typescript'], jsxRuntime: 'automatic', production: true }).code;

describe('full-stack project files', () => {
  it('keeps browser files away from the Move compiler', () => {
    const files = moveOnlyFiles(templates.fullStack.files);
    assert.deepEqual(Object.keys(files).sort(), ['Move.toml', 'sources/counter.move']);
  });

  it('finds the frontend entry, TS tests and languages', () => {
    assert.equal(frontendEntry(templates.fullStack.files), 'frontend/main.tsx');
    assert.equal(isFullStack(templates.helloWorld.files), false);
    assert.deepEqual(tsTestFiles(templates.fullStack.files), ['tests/counter.test.ts']);
    assert.equal(editorLanguage('frontend/App.tsx'), 'typescript');
    assert.equal(editorLanguage('sources/a.move'), 'move');
    assert.equal(editorLanguage('Move.toml'), 'move');
  });

  it('starts the Blank project first with one empty module file', () => {
    assert.equal(Object.keys(templates)[0], 'blank');
    assert.equal(templates.blank.files['sources/blank.move'], '');
    assert.match(templates.blank.files['Move.toml'], /edition = "2024"/);
    assert.match(templates.blank.files['Move.toml'], /name = "blank"/);
  });
});

describe('api route matching', () => {
  const routes = ['api/counter.ts', 'api/index.ts', 'api/users/[id].ts', 'api/users/me.ts', 'api/files/[...rest].ts'];
  it('matches static, index, dynamic and catch-all routes', () => {
    assert.deepEqual(matchApiRoute(routes, '/api/counter'), { file: 'api/counter.ts', params: {} });
    assert.deepEqual(matchApiRoute(routes, '/api/counter?id=0x1'), { file: 'api/counter.ts', params: {} });
    assert.deepEqual(matchApiRoute(routes, '/api'), { file: 'api/index.ts', params: {} });
    assert.deepEqual(matchApiRoute(routes, '/api/users/7'), { file: 'api/users/[id].ts', params: { id: '7' } });
    assert.deepEqual(matchApiRoute(routes, '/api/users/me'), { file: 'api/users/me.ts', params: {} });
    assert.deepEqual(matchApiRoute(routes, '/api/files/a/b.txt'), { file: 'api/files/[...rest].ts', params: { rest: 'a/b.txt' } });
  });
  it('returns null outside /api and for unknown routes', () => {
    assert.equal(matchApiRoute(routes, '/apiary'), null);
    assert.equal(matchApiRoute(routes, '/api/nope/deeper'), null);
    assert.equal(matchApiRoute({ 'api/counter.ts': '' }, '/api/counter')?.file, 'api/counter.ts');
  });
});

describe('module graph', () => {
  it('finds and rewrites import specifiers', () => {
    const code = "import a from './a';\nimport { b } from \"b\";\nexport * from './c';\nimport './d.css';\nconst e = import('./e');";
    assert.deepEqual(importSpecifiers(code), ['./a', 'b', './c', './d.css', './e']);
    assert.equal(rewriteSpecifiers("import a from './a';", (s) => (s === './a' ? 'data:x' : s)), "import a from 'data:x';");
  });

  it('compiles the full-stack frontend dependencies first', () => {
    const files = { ...templates.fullStack.files, 'generated/counter.ts': "export const PACKAGE_ID = '0x1';\nexport function increment() {}\n" };
    const graph = buildModuleGraph(files, ['frontend/main.tsx'], {
      bare: (s) => (s === '@yp/env' || s.startsWith('react') || s.startsWith('@mysten/') ? 'https://rt/' + s : undefined),
      transpile: strip,
      toUrl: (code, path) => 'mod:' + path + ':' + code.length,
    });
    assert.deepEqual(graph.order, ['generated/counter.ts', 'frontend/App.tsx', 'frontend/styles.css', 'frontend/main.tsx']);
    assert.ok(graph.urls['frontend/main.tsx'].startsWith('mod:frontend/main.tsx'));
  });

  it('explains missing bindings, unknown packages and cycles', () => {
    const opts = { bare: () => undefined, transpile: strip, toUrl: (c: string) => c };
    assert.throws(() => buildModuleGraph({ 'a.ts': "import x from './generated/counter';\nconsole.log(x);" }, ['a.ts'], opts), /Build and deploy/);
    assert.throws(() => buildModuleGraph({ 'a.ts': "import x from 'left-pad';\nconsole.log(x);" }, ['a.ts'], opts), /left-pad.*not available/);
    assert.throws(() => buildModuleGraph({ 'a.ts': "import './b';", 'b.ts': "import './a';" }, ['a.ts'], opts), (error: unknown) => error instanceof GraphError && /cycle/.test(error.message));
  });

  it('writes the env module', () => {
    const source = envModuleSource({ network: 'testnet', packageId: '0x2', objects: { Counter: '0x3' }, address: null, rpcUrl: 'https://x' });
    assert.match(source, /"Counter":"0x3"/);
    assert.match(source, /export default env/);
  });
});

describe('deploy env', () => {
  it('names created objects by struct and skips the UpgradeCap', () => {
    assert.deepEqual(namedObjects([
      { objectId: '0xa', type: '0x2::package::UpgradeCap' },
      { objectId: '0xb', type: '0x9::counter::Counter' },
      { objectId: '0xc', type: 'package' },
      { objectId: '0xd', type: '0x9::coin::TreasuryCap<0x9::my::MY>' },
    ]), { Counter: '0xb', TreasuryCap: '0xd' });
  });

  it('stores one env per project and network', () => {
    const map = new Map<string, string>();
    const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } };
    writeStoredEnv(storage, { projectId: 'p', network: 'testnet', packageId: '0x1', objects: {} });
    writeStoredEnv(storage, { projectId: 'p', network: 'testnet', packageId: '0x2', objects: { Counter: '0x3' } });
    assert.equal(readStoredEnv(storage, 'p', 'testnet')?.packageId, '0x2');
    assert.equal(readStoredEnv(storage, 'p', 'mainnet'), null);
  });
});

describe('binding generation', () => {
  const modules: MoveModuleView[] = [{
    name: 'counter',
    functions: [
      { module: 'counter', name: 'increment', visibility: 'public', isEntry: false, typeParameterCount: 0, parameters: [{ kind: 'ref', mutable: true, of: { kind: 'struct', typeName: '0x9::counter::Counter', typeArguments: [] } }], returns: [] },
      { module: 'counter', name: 'create', visibility: 'public', isEntry: false, typeParameterCount: 0, parameters: [{ kind: 'ref', mutable: true, of: { kind: 'struct', typeName: '0x2::tx_context::TxContext', typeArguments: [] } }], returns: [] },
      { module: 'counter', name: 'set', visibility: 'private', isEntry: true, typeParameterCount: 1, parameters: [{ kind: 'ref', mutable: true, of: { kind: 'struct', typeName: '0x9::counter::Counter', typeArguments: [] } }, { kind: 'primitive', name: 'u64' }, { kind: 'vector', of: { kind: 'primitive', name: 'u8' } }], returns: [] },
      { module: 'counter', name: 'secret', visibility: 'private', isEntry: false, typeParameterCount: 0, parameters: [], returns: [] },
      { module: 'counter', name: 'delete', visibility: 'public', isEntry: false, typeParameterCount: 0, parameters: [], returns: [] },
    ],
  }];
  const out = generateBindings(modules, { packageId: '0xabc', network: 'testnet' });
  const code = out['generated/counter.ts'];

  it('writes one file per module with the package id', () => {
    assert.deepEqual(Object.keys(out), ['generated/counter.ts']);
    assert.match(code, /export const PACKAGE_ID = "0xabc";/);
  });

  it('builds typed move calls and skips private functions and TxContext', () => {
    assert.match(code, /export function increment\(tx: Transaction, args: \{ counter: TransactionObjectInput \}\)/);
    assert.match(code, /arguments: \[tx\.object\(args\.counter\)\]/);
    assert.match(code, /export function create\(tx: Transaction\) \{/);
    assert.match(code, /export function set\(tx: Transaction, args: \{ counter: TransactionObjectInput; arg1: number \| bigint \| string; arg2: Uint8Array \| number\[\] \| string \}, typeArguments: \[string\]\)/);
    assert.match(code, /tx\.pure\.u64\(args\.arg1\)/);
    assert.doesNotMatch(code, /function secret/);
    assert.match(code, /export function delete_\(/);
  });

  it('produces TypeScript that transpiles', () => {
    const js = strip('generated/counter.ts', code);
    assert.match(js, /::counter::increment/);
  });
});

describe('TS test summary', () => {
  it('counts passes and failures and keeps the first error lines', () => {
    const summary = summarizeTsTests([
      { file: 'tests/a.test.ts', name: 'one', ok: true, ms: 3 },
      { file: 'tests/a.test.ts', name: 'two', ok: false, ms: 5.6, error: 'Expected: 1 to be 2' },
      { file: 'tests/b.test.ts', name: 'three', ok: true, ms: 1 },
    ]);
    assert.equal(summary.passed, 2);
    assert.equal(summary.failed, 1);
    assert.equal(summary.ok, false);
    assert.deepEqual(summary.lines, [
      'tests/a.test.ts',
      '  PASS one (3 ms)',
      '  FAIL two (6 ms)',
      '       Expected: 1 to be 2',
      'tests/b.test.ts',
      '  PASS three (1 ms)',
      'TS tests: 2 passed, 1 failed, 3 total',
    ]);
  });

  it('is not ok with no tests or a setup error', () => {
    assert.equal(summarizeTsTests([]).ok, false);
    assert.equal(summarizeTsTests([{ file: 'f', name: 'n', ok: true, ms: 1 }], 'boom').ok, false);
  });
});
