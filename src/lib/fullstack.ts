// SPDX-License-Identifier: GPL-3.0-only

/**
 * Pure helpers for full-stack projects: a Move package plus a browser frontend (frontend/),
 * in-browser API routes (api/), TypeScript tests (tests/*.test.ts) and generated bindings (generated/).
 * Nothing here touches the DOM, so it runs under node tests too.
 */

import type { MoveFunctionView, MoveModuleView, MoveType } from './interact';
import type { FileMap, NetworkName } from './types';

export const RUNTIME_SPECIFIERS: Record<string, string> = {
  react: 'react.js',
  'react/jsx-runtime': 'react-jsx-runtime.js',
  'react/jsx-dev-runtime': 'react-jsx-runtime.js',
  'react-dom': 'react-dom.js',
  'react-dom/client': 'react-dom-client.js',
  '@mysten/sui/transactions': 'sui-transactions.js',
  '@mysten/sui/grpc': 'sui-grpc.js',
  '@mysten/sui/utils': 'sui-utils.js',
  '@mysten/sui/bcs': 'sui-bcs.js',
  '@mysten/sui/client': 'sui-client.js',
  '@mysten/dapp-kit-react': 'yp-dapp-kit.js',
  '@yp/test': 'yp-test.js',
};

/** Code files that run in the browser rather than in the Move compiler. */
export const SCRIPT_FILE = /\.(tsx?|jsx?|mjs|cjs|css|html|json)$/i;

export function isScriptFile(path: string): boolean {
  return SCRIPT_FILE.test(path);
}

/** The Move compiler only needs the package, never the frontend, API routes, or TS tests. */
export function moveOnlyFiles(files: FileMap): FileMap {
  const out: FileMap = {};
  for (const [path, content] of Object.entries(files)) if (!isScriptFile(path)) out[path] = content;
  return out;
}

export function tsTestFiles(files: FileMap): string[] {
  return Object.keys(files).filter((path) => /^tests\/.+\.test\.(ts|tsx|js)$/.test(path)).sort();
}

export function apiRouteFiles(files: FileMap): string[] {
  return Object.keys(files).filter((path) => /^api\/.+\.(ts|js)$/.test(path) && !/\.test\.(ts|js)$/.test(path)).sort();
}

export function frontendEntry(files: FileMap): string | null {
  for (const candidate of ['frontend/main.tsx', 'frontend/main.ts', 'frontend/index.tsx', 'frontend/main.jsx', 'frontend/main.js']) {
    if (files[candidate] !== undefined) return candidate;
  }
  return null;
}

export function isFullStack(files: FileMap): boolean {
  return frontendEntry(files) !== null;
}

/** Monaco language for a project path. Move and anything unknown keep the Move highlighter. */
export function editorLanguage(path: string): string {
  if (/\.tsx?$/.test(path)) return 'typescript';
  if (/\.(jsx?|mjs|cjs)$/.test(path)) return 'javascript';
  if (path.endsWith('.json')) return 'json';
  if (path.endsWith('.html')) return 'html';
  if (path.endsWith('.css')) return 'css';
  if (path.endsWith('.md')) return 'markdown';
  return 'move';
}

// ---------------------------------------------------------------------------------------------
// API routes

export interface RouteMatch {
  file: string;
  params: Record<string, string>;
}

function routePattern(file: string): string[] {
  const route = file.replace(/^api\//, '').replace(/\.(ts|js)$/, '').replace(/(^|\/)index$/, '');
  return route ? route.split('/') : [];
}

function routeRank(file: string): number {
  const pattern = routePattern(file);
  const dynamic = pattern.filter((segment) => segment.startsWith('[')).length;
  const rest = pattern.some((segment) => segment.startsWith('[...')) ? 100 : 0;
  return dynamic * 10 + rest;
}

/** Map a preview request path such as /api/counter or /api/users/7 to an api/ file. */
export function matchApiRoute(files: FileMap | string[], pathname: string): RouteMatch | null {
  const list = Array.isArray(files) ? files : apiRouteFiles(files);
  const clean = pathname.split('?')[0].replace(/\/+$/, '');
  if (clean !== '/api' && !clean.startsWith('/api/')) return null;
  const parts = clean.slice('/api'.length).split('/').filter(Boolean).map((part) => decodeURIComponent(part));
  const ranked = [...list].sort((a, b) => routeRank(a) - routeRank(b));
  for (const file of ranked) {
    const pattern = routePattern(file);
    const params: Record<string, string> = {};
    const last = pattern[pattern.length - 1] ?? '';
    const catchAll = /^\[\.\.\.(\w+)\]$/.test(last);
    if (!catchAll && pattern.length !== parts.length) continue;
    if (catchAll && parts.length < pattern.length) continue;
    let ok = true;
    for (let index = 0; index < pattern.length; index += 1) {
      const segment = pattern[index];
      const rest = segment.match(/^\[\.\.\.(\w+)\]$/);
      if (rest) {
        params[rest[1]] = parts.slice(index).join('/');
        break;
      }
      const dynamic = segment.match(/^\[(\w+)\]$/);
      if (dynamic) params[dynamic[1]] = parts[index];
      else if (segment !== parts[index]) { ok = false; break; }
    }
    if (ok) return { file, params };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Module graph: user files become importable URL modules whose imports point at absolute URLs.

const IMPORT_RE = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])([^'"\n]+)\2/g;

export function importSpecifiers(code: string): string[] {
  const out = new Set<string>();
  for (const match of code.matchAll(IMPORT_RE)) out.add(match[3]);
  return [...out];
}

export function rewriteSpecifiers(code: string, map: (specifier: string) => string): string {
  return code.replace(IMPORT_RE, (whole, lead: string, quote: string, spec: string) => {
    const next = map(spec);
    return next === spec ? whole : lead + quote + next + quote;
  });
}

function normalize(path: string): string {
  const out: string[] = [];
  for (const part of path.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}

export function resolveRelative(files: FileMap, from: string, specifier: string): string | null {
  const dir = from.includes('/') ? from.slice(0, from.lastIndexOf('/')) : '';
  const base = normalize(dir + '/' + specifier);
  const tries = [base, base + '.ts', base + '.tsx', base + '.js', base + '.jsx', base + '.json', base + '/index.ts', base + '/index.tsx', base + '/index.js'];
  if (/\.js$/.test(base)) tries.push(base.replace(/\.js$/, '.ts'), base.replace(/\.js$/, '.tsx'));
  return tries.find((path) => files[path] !== undefined) ?? null;
}

export interface GraphOptions {
  /** Absolute URL for a bare specifier, or undefined when the preview does not provide it. */
  bare: (specifier: string) => string | undefined;
  /** Turn one source file into browser JavaScript (TS and JSX stripped, ESM kept). */
  transpile: (path: string, source: string) => string;
  /** Wrap finished code as an importable URL. */
  toUrl: (code: string, path: string) => string;
}

export interface ModuleGraph {
  urls: Record<string, string>;
  order: string[];
}

export class GraphError extends Error {
  readonly file?: string;
  constructor(message: string, file?: string) {
    super(message);
    this.file = file;
  }
}

/** Compile every file reachable from the entries, dependencies first. Cycles are reported. */
export function buildModuleGraph(files: FileMap, entries: string[], options: GraphOptions): ModuleGraph {
  const urls: Record<string, string> = {};
  const order: string[] = [];
  const state = new Map<string, 'visiting' | 'done'>();

  const visit = (path: string, chain: string[]) => {
    if (state.get(path) === 'done') return;
    if (state.get(path) === 'visiting') {
      throw new GraphError('Import cycle: ' + [...chain, path].join(' -> ') + '. The preview loads files without a bundler, so break the cycle.', path);
    }
    state.set(path, 'visiting');
    const source = files[path];
    let code: string;
    if (path.endsWith('.css')) {
      code = 'const s=document.createElement("style");s.setAttribute("data-file",' + JSON.stringify(path) + ');s.textContent=' + JSON.stringify(source) + ';document.head.appendChild(s);export default ' + JSON.stringify(source) + ';';
    } else if (path.endsWith('.json')) {
      try { JSON.parse(source); } catch { throw new GraphError(path + ' is not valid JSON.', path); }
      code = 'export default ' + source + ';';
    } else {
      try {
        code = options.transpile(path, source);
      } catch (error) {
        throw new GraphError(path + ': ' + (error instanceof Error ? error.message : String(error)), path);
      }
    }
    const mapping = new Map<string, string>();
    for (const specifier of importSpecifiers(code)) {
      if (specifier.startsWith('.') || specifier.startsWith('/')) {
        const target = specifier.startsWith('/')
          ? resolveRelative(files, '', specifier.slice(1))
          : resolveRelative(files, path, specifier);
        if (!target) {
          const hint = specifier.includes('generated/') ? ' Build and deploy the package to generate its bindings.' : '';
          throw new GraphError(path + ': cannot find ' + specifier + '.' + hint, path);
        }
        visit(target, [...chain, path]);
        mapping.set(specifier, urls[target]);
      } else if (/^(data|blob|https?):/.test(specifier)) {
        continue;
      } else {
        const url = options.bare(specifier);
        if (!url) {
          throw new GraphError(path + ': the package "' + specifier + '" is not available in the browser runtime. Available: ' + Object.keys(RUNTIME_SPECIFIERS).concat('@yp/env').join(', ') + '.', path);
        }
        mapping.set(specifier, url);
      }
    }
    const rewritten = rewriteSpecifiers(code, (specifier) => mapping.get(specifier) ?? specifier);
    urls[path] = options.toUrl(rewritten, path);
    order.push(path);
    state.set(path, 'done');
  };

  for (const entry of entries) {
    if (files[entry] === undefined) throw new GraphError(entry + ' is not in the project.', entry);
    visit(entry, []);
  }
  return { urls, order };
}

// ---------------------------------------------------------------------------------------------
// Runtime env shared by the preview, API routes and TS tests.

export interface FullStackEnv {
  network: NetworkName;
  packageId: string | null;
  /** Objects created when the package was published, keyed by struct name (Counter -> 0x...). */
  objects: Record<string, string>;
  address: string | null;
  rpcUrl: string;
}

export const RPC_URLS: Record<NetworkName, string> = {
  testnet: 'https://fullnode.testnet.sui.io:443',
  mainnet: 'https://fullnode.mainnet.sui.io:443',
};

export function envModuleSource(env: FullStackEnv): string {
  return 'export const env = Object.freeze(' + JSON.stringify(env) + ');\nexport default env;\n';
}

/** Name the objects a publish created by their struct name, skipping the package and UpgradeCap. */
export function namedObjects(created: { objectId: string; type?: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const item of created) {
    if (!item.type || item.type === 'package' || /::package::UpgradeCap$/.test(item.type)) continue;
    const name = item.type.split('<')[0].split('::').pop();
    if (name && !out[name]) out[name] = item.objectId;
  }
  return out;
}

const ENV_KEY = 'yeti-playground-fullstack-env';

export interface StoredEnv { projectId: string; network: NetworkName; packageId: string; objects: Record<string, string> }

export function readStoredEnv(storage: Pick<Storage, 'getItem'>, projectId: string, network: NetworkName): StoredEnv | null {
  try {
    const list = JSON.parse(storage.getItem(ENV_KEY) ?? '[]') as StoredEnv[];
    return list.find((item) => item.projectId === projectId && item.network === network) ?? null;
  } catch {
    return null;
  }
}

export function writeStoredEnv(storage: Pick<Storage, 'getItem' | 'setItem'>, record: StoredEnv) {
  let list: StoredEnv[] = [];
  try { list = JSON.parse(storage.getItem(ENV_KEY) ?? '[]') as StoredEnv[]; } catch { list = []; }
  const next = [record, ...list.filter((item) => !(item.projectId === record.projectId && item.network === record.network))].slice(0, 50);
  storage.setItem(ENV_KEY, JSON.stringify(next));
}

// ---------------------------------------------------------------------------------------------
// Typed bindings from a compiled package ABI.

const RESERVED = new Set(['break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'function', 'if', 'import', 'in', 'instanceof', 'new', 'null', 'return', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'var', 'void', 'while', 'with', 'yield', 'let', 'static', 'await', 'implements', 'interface', 'package', 'private', 'protected', 'public']);

function safeName(name: string): string {
  const clean = name.replace(/[^A-Za-z0-9_$]/g, '_');
  return RESERVED.has(clean) ? clean + '_' : clean;
}

function isTxContextType(type: MoveType): boolean {
  const inner = type.kind === 'ref' ? type.of : type;
  return inner.kind === 'struct' && /(::tx_context::TxContext|^TxContext)$/.test(inner.typeName);
}

const INTS = new Set(['u8', 'u16', 'u32', 'u64', 'u128', 'u256']);

interface ParamPlan { name: string; tsType: string; encode: (value: string) => string }

function paramPlan(type: MoveType, index: number, used: Set<string>): ParamPlan {
  const inner = type.kind === 'ref' ? type.of : type;
  const byRef = type.kind === 'ref';
  const unique = (base: string) => {
    const root = safeName(base);
    let name = root;
    let n = 2;
    while (used.has(name)) name = root + n++;
    used.add(name);
    return name;
  };
  if (!byRef && inner.kind === 'primitive') {
    if (inner.name === 'bool') return { name: unique('arg' + index), tsType: 'boolean', encode: (v) => 'tx.pure.bool(' + v + ')' };
    if (inner.name === 'address') return { name: unique('arg' + index), tsType: 'string', encode: (v) => 'tx.pure.address(' + v + ')' };
    if (INTS.has(inner.name)) {
      const small = inner.name === 'u8' || inner.name === 'u16' || inner.name === 'u32';
      return { name: unique('arg' + index), tsType: small ? 'number' : 'number | bigint | string', encode: (v) => 'tx.pure.' + inner.name + '(' + v + ')' };
    }
  }
  if (!byRef && inner.kind === 'vector' && inner.of.kind === 'primitive') {
    const of = inner.of.name;
    if (of === 'u8') return { name: unique('arg' + index), tsType: 'Uint8Array | number[] | string', encode: (v) => '(typeof ' + v + " === 'string' ? tx.pure.string(" + v + ") : tx.pure.vector('u8', Array.from(" + v + ')))' };
    if (INTS.has(of) || of === 'bool' || of === 'address') {
      return { name: unique('arg' + index), tsType: of === 'bool' ? 'boolean[]' : of === 'address' ? 'string[]' : '(number | bigint | string)[]', encode: (v) => "tx.pure.vector('" + of + "', " + v + ')' };
    }
  }
  if (!byRef && inner.kind === 'struct' && /::(string::String|ascii::String)$/.test(inner.typeName)) {
    return { name: unique('arg' + index), tsType: 'string', encode: (v) => 'tx.pure.string(' + v + ')' };
  }
  if (!byRef && inner.kind === 'struct' && /::object::ID$/.test(inner.typeName)) {
    return { name: unique('arg' + index), tsType: 'string', encode: (v) => 'tx.pure.id(' + v + ')' };
  }
  if (inner.kind === 'struct') {
    const short = inner.typeName.split('<')[0].split('::').pop() || 'object';
    return { name: unique(short.charAt(0).toLowerCase() + short.slice(1)), tsType: 'TransactionObjectInput', encode: (v) => 'tx.object(' + v + ')' };
  }
  return { name: unique('arg' + index), tsType: 'TransactionArgument', encode: (v) => v };
}

function functionBinding(fn: MoveFunctionView): string {
  const used = new Set<string>(['tx', 'args', 'typeArguments']);
  const params = fn.parameters.filter((type) => !isTxContextType(type)).map((type, index) => paramPlan(type, index, used));
  const signature = ['tx: Transaction'];
  if (params.length) signature.push('args: { ' + params.map((p) => p.name + ': ' + p.tsType).join('; ') + ' }');
  if (fn.typeParameterCount > 0) signature.push('typeArguments: [' + Array.from({ length: fn.typeParameterCount }, () => 'string').join(', ') + ']');
  const body = [
    '  return tx.moveCall({',
    '    target: `${PACKAGE_ID}::' + fn.module + '::' + fn.name + '`,',
    fn.typeParameterCount > 0 ? '    typeArguments,' : '',
    '    arguments: [' + params.map((p) => p.encode('args.' + p.name)).join(', ') + '],',
    '  });',
  ].filter(Boolean).join('\n');
  const kind = fn.isEntry ? (fn.visibility === 'public' ? 'public entry' : 'entry') : 'public';
  return '/** ' + kind + ' fun ' + fn.module + '::' + fn.name + ' */\nexport function ' + safeName(fn.name) + '(' + signature.join(', ') + ') {\n' + body + '\n}';
}

/** One TypeScript file per module under generated/, with the deployed package id baked in. */
export function generateBindings(modules: MoveModuleView[], options: { packageId: string; network: NetworkName }): FileMap {
  const out: FileMap = {};
  for (const mod of modules) {
    const callable = mod.functions.filter((fn) => fn.visibility === 'public' || fn.isEntry);
    const lines = [
      "// Generated by Yeti's Playground from the " + mod.name + ' module ABI after deploy. Edits are replaced on the next deploy.',
      "import { Transaction, type TransactionArgument, type TransactionObjectInput } from '@mysten/sui/transactions';",
      '',
      'export const PACKAGE_ID = ' + JSON.stringify(options.packageId) + ';',
      'export const NETWORK = ' + JSON.stringify(options.network) + ';',
      'export const MODULE = ' + JSON.stringify(mod.name) + ';',
      '',
      'export type Arg = TransactionArgument | TransactionObjectInput;',
      '',
      ...callable.map(functionBinding).flatMap((block) => [block, '']),
      'export function newTransaction(): Transaction {',
      '  return new Transaction();',
      '}',
      '',
    ];
    out['generated/' + mod.name + '.ts'] = lines.join('\n');
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// TypeScript test results.

export interface TsTestResult {
  file: string;
  name: string;
  ok: boolean;
  ms: number;
  error?: string;
}

export interface TsTestSummary {
  passed: number;
  failed: number;
  total: number;
  ok: boolean;
  lines: string[];
}

export function summarizeTsTests(results: TsTestResult[], setupError?: string): TsTestSummary {
  const passed = results.filter((item) => item.ok).length;
  const failed = results.length - passed;
  const lines: string[] = [];
  let file = '';
  for (const item of results) {
    if (item.file !== file) {
      file = item.file;
      lines.push(file);
    }
    lines.push('  ' + (item.ok ? 'PASS' : 'FAIL') + ' ' + item.name + ' (' + Math.round(item.ms) + ' ms)');
    if (!item.ok && item.error) lines.push(...item.error.split('\n').slice(0, 6).map((line) => '       ' + line));
  }
  if (setupError) lines.push('Test runner: ' + setupError);
  const ok = !setupError && failed === 0 && results.length > 0;
  lines.push('TS tests: ' + passed + ' passed, ' + failed + ' failed, ' + results.length + ' total');
  return { passed, failed, total: results.length, ok, lines };
}
