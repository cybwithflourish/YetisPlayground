// SPDX-License-Identifier: GPL-3.0-only

/**
 * The yp. ↔ runner handoff protocol. Pure and dependency-free, so the main app and the runner share
 * the exact same file: src/lib/runner-protocol.ts in yp. is copied to runner/src/protocol.ts
 * (a yp. unit test fails if the two drift apart).
 *
 * Flow: yp. opens the runner with #session=<id>. The runner posts yp:runner:ready to window.opener,
 * yp. answers with yp:runner:load (name + files), then streams yp:runner:file-update on every edit.
 * The runner can send yp:runner:sync-back with files changed in its terminal. Both sides check
 * event.origin and the session id on every message.
 */

export type RunnerFileMap = Record<string, string>;

export const RUNNER_PROTOCOL_VERSION = 1;
export const DEFAULT_ALLOWED_ORIGINS = ['https://yp.cybwithflourish.tech', 'http://localhost:3000'];

export type RunnerMessage =
  | { type: 'yp:runner:ready'; version: number; session: string }
  | { type: 'yp:runner:load'; version: number; session: string; name: string; files: RunnerFileMap; root?: string }
  | { type: 'yp:runner:file-update'; version: number; session: string; upserts: RunnerFileMap; deletes: string[] }
  | { type: 'yp:runner:sync-back'; version: number; session: string; upserts: RunnerFileMap; deletes: string[] }
  | { type: 'yp:runner:status'; version: number; session: string; state: RunnerState; detail?: string };

export type RunnerState = 'booting' | 'installing' | 'starting' | 'running' | 'stopped' | 'error';

const STATES: RunnerState[] = ['booting', 'installing', 'starting', 'running', 'stopped', 'error'];

function isFileMap(value: unknown): value is RunnerFileMap {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.entries(value as Record<string, unknown>).every(([key, text]) => safePath(key) && typeof text === 'string');
}

/** Relative, normalized paths only. No absolute paths, no .. segments. */
export function safePath(path: string): boolean {
  if (!path || path.length > 1024 || path.startsWith('/') || path.includes('\\') || path.includes('\0')) return false;
  return path.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

/** Checks the shape of an incoming message. Anything else is ignored. */
export function isRunnerMessage(data: unknown): data is RunnerMessage {
  if (!data || typeof data !== 'object') return false;
  const message = data as Record<string, unknown>;
  if (typeof message.type !== 'string' || message.version !== RUNNER_PROTOCOL_VERSION) return false;
  if (typeof message.session !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(message.session)) return false;
  switch (message.type) {
    case 'yp:runner:ready':
      return true;
    case 'yp:runner:load':
      return typeof message.name === 'string' && isFileMap(message.files) && (message.root === undefined || (typeof message.root === 'string' && (message.root === '' || safePath(message.root))));
    case 'yp:runner:file-update':
    case 'yp:runner:sync-back':
      return isFileMap(message.upserts) && Array.isArray(message.deletes) && message.deletes.every((item) => typeof item === 'string' && safePath(item));
    case 'yp:runner:status':
      return typeof message.state === 'string' && STATES.includes(message.state as RunnerState) && (message.detail === undefined || typeof message.detail === 'string');
    default:
      return false;
  }
}

/** Origins from a comma or space separated list. Falls back to the defaults when empty. */
export function parseAllowedOrigins(value: string | undefined | null): string[] {
  const list = (value ?? '')
    .split(/[\s,]+/)
    .map((item) => normalizeOrigin(item))
    .filter((item): item is string => Boolean(item));
  return list.length > 0 ? [...new Set(list)] : [...DEFAULT_ALLOWED_ORIGINS];
}

/** scheme://host[:port] of a URL, or null when it is not an http(s) URL. */
export function normalizeOrigin(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function isAllowedOrigin(origin: string, allowed: string[]): boolean {
  const normalized = normalizeOrigin(origin);
  return normalized !== null && allowed.includes(normalized);
}

export type PackageManager = 'pnpm' | 'yarn' | 'npm';

export interface NodeRoot {
  /** Folder holding package.json. Empty string is the project root. */
  dir: string;
  name: string;
  packageManager: PackageManager;
  scripts: Record<string, string>;
  /** Script that starts a dev server: dev, start, or preview. Null when none exists. */
  devScript: string | null;
}

const IGNORED = /(^|\/)(node_modules|\.git|dist|build|\.next|out|coverage|\.astro|\.turbo|\.vercel)(\/|$)/;
const PREFERRED_DIRS = ['', 'frontend', 'web', 'app', 'demo', 'website', 'site', 'client', 'apps/web', 'packages/app'];

function lockfileManager(files: RunnerFileMap, dir: string): PackageManager | null {
  const prefix = dir ? dir + '/' : '';
  if (files[prefix + 'pnpm-lock.yaml'] !== undefined) return 'pnpm';
  if (files[prefix + 'yarn.lock'] !== undefined) return 'yarn';
  if (files[prefix + 'package-lock.json'] !== undefined) return 'npm';
  return null;
}

/** pnpm, yarn or npm: the packageManager field, then a lockfile in the folder, then at the repo root. */
export function detectPackageManager(files: RunnerFileMap, dir: string): PackageManager {
  const prefix = dir ? dir + '/' : '';
  for (const manifest of [prefix + 'package.json', 'package.json']) {
    try {
      const field = (JSON.parse(files[manifest] ?? '{}') as { packageManager?: unknown }).packageManager;
      if (typeof field === 'string') {
        const name = field.split('@')[0];
        if (name === 'pnpm' || name === 'yarn' || name === 'npm') return name;
      }
    } catch {
      // Bad JSON: keep looking.
    }
  }
  return lockfileManager(files, dir) ?? lockfileManager(files, '') ?? 'npm';
}

/** Every folder with a package.json the runner can start, best first. */
export function nodeRoots(files: RunnerFileMap): NodeRoot[] {
  const roots: NodeRoot[] = [];
  for (const path of Object.keys(files)) {
    if (!(path === 'package.json' || path.endsWith('/package.json')) || IGNORED.test(path)) continue;
    const dir = path === 'package.json' ? '' : path.slice(0, -'/package.json'.length);
    let manifest: { name?: unknown; scripts?: unknown } = {};
    try {
      manifest = JSON.parse(files[path]) as typeof manifest;
    } catch {
      manifest = {};
    }
    const scripts: Record<string, string> = {};
    if (manifest.scripts && typeof manifest.scripts === 'object') {
      for (const [key, value] of Object.entries(manifest.scripts as Record<string, unknown>)) if (typeof value === 'string') scripts[key] = value;
    }
    const devScript = ['dev', 'start', 'preview'].find((key) => scripts[key]) ?? null;
    roots.push({
      dir,
      name: typeof manifest.name === 'string' && manifest.name ? manifest.name : dir || '(root)',
      packageManager: detectPackageManager(files, dir),
      scripts,
      devScript,
    });
  }
  const rank = (root: NodeRoot) => {
    const preferred = PREFERRED_DIRS.indexOf(root.dir);
    return (root.devScript ? 0 : 100) + (preferred === -1 ? 50 + root.dir.split('/').length : preferred);
  };
  return roots.sort((a, b) => rank(a) - rank(b) || a.dir.localeCompare(b.dir));
}

/** Shell commands for a package manager. */
export function commandsFor(manager: PackageManager, devScript: string | null): { install: string[]; dev: string[] | null } {
  const install = manager === 'npm' ? ['npm', 'install'] : manager === 'yarn' ? ['yarn', 'install'] : ['pnpm', 'install'];
  if (!devScript) return { install, dev: null };
  const dev = manager === 'npm' ? ['npm', 'run', devScript] : [manager, devScript];
  return { install, dev };
}

/** Files that differ between two snapshots, as a file-update payload. */
export function fileDelta(previous: RunnerFileMap, next: RunnerFileMap): { upserts: RunnerFileMap; deletes: string[] } {
  const upserts: RunnerFileMap = {};
  for (const [path, text] of Object.entries(next)) if (previous[path] !== text) upserts[path] = text;
  const deletes = Object.keys(previous).filter((path) => next[path] === undefined);
  return { upserts, deletes };
}

export function newSessionId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
