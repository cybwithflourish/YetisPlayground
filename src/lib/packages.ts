// SPDX-License-Identifier: GPL-3.0-only

import type { FileMap, NetworkName, ProjectOrigin, RepoKind } from './types';

const IGNORED = /(^|\/)(target|build|node_modules|\.git)(\/|$)/;
const FRAMEWORK_DIRS = new Set(['sui-framework', 'move-stdlib', 'sui-system', 'bridge']);

export interface GitHubLocation {
  owner: string;
  repo: string;
  /** Set for /tree/ and /blob/ URLs. A branch can contain slashes, so this stays unsplit until GitHub answers. */
  tree?: { kind: 'tree' | 'blob'; segments: string[] };
}

export interface TreeRefCandidate {
  ref: string;
  path?: string;
}

export interface PackageCandidate {
  /** Directory that contains Move.toml. Empty string is the repo root. */
  dir: string;
  label: string;
  score: number;
  hasSources: boolean;
}

export function parseGitHubUrl(input: string): GitHubLocation | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  let url: URL;
  try {
    url = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (host !== 'github.com') return null;

  const parts = url.pathname.split('/').filter(Boolean);
  if (parts.length < 2) return null;

  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/, '');
  if (!owner || !repo) return null;

  if (parts.length === 2) return { owner, repo };

  const kind = parts[2];
  if ((kind === 'tree' || kind === 'blob') && parts.length >= 4) {
    return {
      owner,
      repo,
      tree: { kind, segments: parts.slice(3).map(decodeURIComponent) },
    };
  }

  return { owner, repo };
}

/** Longer branch names are tried first, so `framework/testnet` wins over `framework`. */
export function treeRefCandidates(kind: 'tree' | 'blob', segments: string[]): TreeRefCandidate[] {
  const dirSegments = kind === 'blob' ? segments.slice(0, -1) : segments;
  if (dirSegments.length === 0) return [];
  const candidates: TreeRefCandidate[] = [];
  for (let size = dirSegments.length; size >= 1; size -= 1) {
    const path = dirSegments.slice(size).join('/');
    const ref = dirSegments.slice(0, size).join('/');
    candidates.push(path ? { ref, path } : { ref });
  }
  return candidates;
}

export function detectMovePackages(paths: string[], scopePrefix = ''): PackageCandidate[] {
  const scope = scopePrefix.replace(/^\/+|\/+$/g, '');
  const visible = paths.filter((path) => {
    if (IGNORED.test(path)) return false;
    if (!scope) return true;
    return path === scope || path.startsWith(`${scope}/`);
  });

  const tomls = visible.filter((path) => path === 'Move.toml' || path.endsWith('/Move.toml'));
  const candidates = tomls.map((tomlPath) => {
    const dir = tomlPath === 'Move.toml' ? '' : tomlPath.slice(0, -'/Move.toml'.length);
    const prefix = dir ? `${dir}/` : '';
    const hasSources = visible.some((path) => path.startsWith(`${prefix}sources/`) && path.endsWith('.move'));
    const hasTests = visible.some((path) => path.startsWith(`${prefix}tests/`) && path.endsWith('.move'));
    const name = dir.split('/').filter(Boolean).pop() ?? '(repo root)';
    let score = 0;
    if (hasSources) score += 10;
    if (hasTests) score += 2;
    if (/(^|\/)(packages|contracts|move)(\/|$)/.test(dir)) score += 5;
    if (FRAMEWORK_DIRS.has(name)) score -= 30;
    return { dir, label: dir || name, score, hasSources };
  });

  return candidates.sort((a, b) => b.score - a.score || a.dir.length - b.dir.length || a.dir.localeCompare(b.dir));
}

/** Directory of the closest Move.toml at or above `start`. Null when none exists. */
export function nearestPackageDir(paths: string[], start: string): string | null {
  const tomls = new Set(paths.filter((path) => path === 'Move.toml' || path.endsWith('/Move.toml')));
  let dir = start.replace(/^\/+|\/+$/g, '');
  while (true) {
    const toml = dir ? `${dir}/Move.toml` : 'Move.toml';
    if (tomls.has(toml)) return dir;
    const slash = dir.lastIndexOf('/');
    if (slash === -1) return null;
    dir = dir.slice(0, slash);
  }
}

export function isEditablePackageFile(relativePath: string): boolean {
  if (relativePath === 'Move.toml' || relativePath === 'Move.lock' || relativePath === 'Published.toml') return true;
  return /^(sources|tests|examples|scripts)\/.+\.move$/.test(relativePath);
}

export function ignoredImportPath(path: string): boolean {
  return IGNORED.test(path);
}

export function stripSingleRoot(files: FileMap): FileMap {
  const keys = Object.keys(files);
  if (keys.length === 0) return files;
  const first = keys[0].split('/')[0];
  if (!first || !keys.every((key) => key === first || key.startsWith(`${first}/`))) return files;
  if (!keys.some((key) => key.startsWith(`${first}/`))) return files;
  const out: FileMap = {};
  for (const [key, value] of Object.entries(files)) {
    if (key === first) continue;
    out[key.slice(first.length + 1)] = value;
  }
  return out;
}

export function packageFiles(files: FileMap, packageDir: string): FileMap {
  const prefix = packageDir ? `${packageDir}/` : '';
  const out: FileMap = {};
  for (const [path, contents] of Object.entries(files)) {
    if (prefix && !path.startsWith(prefix)) continue;
    const relative = prefix ? path.slice(prefix.length) : path;
    if (!relative || !isEditablePackageFile(relative)) continue;
    out[relative] = contents;
  }
  return out;
}

export function packageNameFromToml(toml: string): string | null {
  const match = toml.match(/^\s*name\s*=\s*"([^"]+)"/m);
  return match?.[1] ?? null;
}

export function filesForNetwork(files: FileMap, network: NetworkName): { files: FileMap; rewritten: boolean } {
  const toml = files['Move.toml'];
  if (!toml) return { files, rewritten: false };
  const next = toml.replace(
    /rev\s*=\s*["']framework\/(testnet|mainnet|devnet)["']/g,
    `rev = "framework/${network}"`,
  );
  if (next === toml) return { files, rewritten: false };
  return { files: { ...files, 'Move.toml': next }, rewritten: true };
}

/** Account and repo page for a GitHub import. Nested packages open the imported folder. */
export function githubOriginLink(origin?: ProjectOrigin): { owner: string; repo: string; href: string } | null {
  if (origin?.kind !== 'github' || !origin.git) return null;
  const parsed = parseGitHubUrl(origin.git);
  if (!parsed) return null;
  const href = `https://github.com/${parsed.owner}/${parsed.repo}`;
  if (!origin.subdir) return { owner: parsed.owner, repo: parsed.repo, href };
  const ref = (origin.rev || 'main').split('/').map(encodeURIComponent).join('/');
  const path = origin.subdir.split('/').map(encodeURIComponent).join('/');
  return { owner: parsed.owner, repo: parsed.repo, href: `${href}/tree/${ref}/${path}` };
}

export function rootGitFromOrigin(origin?: ProjectOrigin): { git: string; rev: string; subdir?: string } | undefined {
  if (origin?.kind !== 'github' || !origin.git || !origin.rev) return undefined;
  return { git: origin.git, rev: origin.rev, subdir: origin.subdir || undefined };
}

export function normalizeDependencyId(value: string): string {
  const hex = value.trim().replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]+$/.test(hex)) {
    throw new Error(`Dependency id is not hex: ${value}`);
  }
  return `0x${hex.padStart(64, '0')}`;
}

export function shortAddress(address: string): string {
  if (address.length <= 12) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}


// ---------------------------------------------------------------------------
// Whole-repo import: classification and file filtering.

/** npm packages that mark a codebase as a Sui app. */
export const SUI_SDK_PACKAGES = [
  '@mysten/sui',
  '@mysten/sui.js',
  '@mysten/dapp-kit',
  '@mysten/dapp-kit-react',
  '@mysten/dapp-kit-core',
  '@mysten/zklogin',
  '@mysten/kiosk',
  '@mysten/suins',
  '@mysten/enoki',
  '@mysten/walrus',
  '@mysten/seal',
  '@mysten/deepbook',
  '@mysten/deepbook-v3',
  '@mysten/wallet-standard',
  '@mysten/bcs',
  '@mysten/codegen',
];

export const WHOLE_REPO_MAX_FILES = 500;
export const WHOLE_REPO_MAX_BYTES = 15_000_000;
/** Files above this size are skipped in a whole-repo import (minified bundles, data dumps). */
export const WHOLE_REPO_MAX_FILE_BYTES = 1_000_000;
/** Lockfiles above this size are skipped. The project still lists its dependencies in package.json. */
export const LOCKFILE_MAX_BYTES = 300_000;

const WHOLE_REPO_IGNORED_DIR = /(^|\/)(\.git|node_modules|dist|build|\.next|out|coverage|target|\.turbo|\.vercel|\.cache|\.parcel-cache|\.svelte-kit|\.astro|\.nuxt|\.output|\.expo|__pycache__|\.venv|venv)(\/|$)/;

const BINARY_EXTENSIONS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'ico', 'icns', 'tif', 'tiff', 'psd', 'heic',
  'woff', 'woff2', 'ttf', 'otf', 'eot',
  'mp3', 'mp4', 'wav', 'ogg', 'webm', 'mov', 'avi', 'flac', 'm4a',
  'zip', 'gz', 'tgz', 'tar', 'rar', '7z', 'bz2', 'xz', 'zst',
  'wasm', 'exe', 'dll', 'so', 'dylib', 'bin', 'class', 'jar', 'o', 'a', 'node', 'pyc',
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'key', 'numbers', 'pages',
  'sqlite', 'db', 'lockb', 'mv', 'glb', 'gltf', 'fbx', 'blend', 'obj',
]);

const LOCKFILES = new Set(['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'Cargo.lock', 'poetry.lock', 'composer.lock', 'Gemfile.lock']);

export interface RepoEntry {
  path: string;
  /** Bytes, from the GitHub tree. Unknown sizes count as 0. */
  size?: number;
  /** Git blob sha, from the GitHub tree. */
  sha?: string;
}

export type SkipReason = 'ignored-folder' | 'binary' | 'too-large' | 'lockfile';

export interface WholeRepoSelection {
  files: RepoEntry[];
  bytes: number;
  skipped: Record<SkipReason, number>;
}

export function isBinaryPath(path: string): boolean {
  const name = path.split('/').pop() ?? path;
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return false;
  return BINARY_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
}

/** Why a path stays out of a whole-repo import, or null when it is imported. */
export function wholeRepoSkipReason(entry: RepoEntry): SkipReason | null {
  if (WHOLE_REPO_IGNORED_DIR.test(entry.path)) return 'ignored-folder';
  if (isBinaryPath(entry.path)) return 'binary';
  const name = entry.path.split('/').pop() ?? entry.path;
  const size = entry.size ?? 0;
  if (LOCKFILES.has(name) && size > LOCKFILE_MAX_BYTES) return 'lockfile';
  if (size > WHOLE_REPO_MAX_FILE_BYTES) return 'too-large';
  return null;
}

/** Text and source files a whole-repo import downloads, sorted by path. */
export function selectWholeRepoFiles(entries: RepoEntry[], scope = ''): WholeRepoSelection {
  const prefix = scope ? scope.replace(/^\/+|\/+$/g, '') + '/' : '';
  const skipped: Record<SkipReason, number> = { 'ignored-folder': 0, binary: 0, 'too-large': 0, lockfile: 0 };
  const files: RepoEntry[] = [];
  let bytes = 0;
  for (const entry of entries) {
    if (prefix && !entry.path.startsWith(prefix)) continue;
    const reason = wholeRepoSkipReason(entry);
    if (reason) {
      skipped[reason] += 1;
      continue;
    }
    files.push(entry);
    bytes += entry.size ?? 0;
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  return { files, bytes, skipped };
}

/** A whole-repo selection that is over the limits, with the reason in words. Null when it fits. */
export function wholeRepoLimitError(selection: Pick<WholeRepoSelection, 'files' | 'bytes'>): string | null {
  if (selection.files.length > WHOLE_REPO_MAX_FILES) {
    return 'That repository has ' + selection.files.length + ' source files. The limit is ' + WHOLE_REPO_MAX_FILES + '. Import the contract only, or paste a folder URL.';
  }
  if (selection.bytes > WHOLE_REPO_MAX_BYTES) {
    return 'That repository has ' + formatBytes(selection.bytes) + ' of source files. The limit is ' + formatBytes(WHOLE_REPO_MAX_BYTES) + '. Import the contract only, or paste a folder URL.';
  }
  return null;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1000) return bytes + '\u00a0B';
  if (bytes < 1_000_000) return (bytes / 1000).toFixed(bytes < 10_000 ? 1 : 0) + '\u00a0KB';
  return (bytes / 1_000_000).toFixed(1) + '\u00a0MB';
}

/** package.json files worth reading to classify a repo: the root first, then the shallowest, at most `limit`. */
export function packageJsonPaths(paths: string[], limit = 12): string[] {
  return paths
    .filter((path) => (path === 'package.json' || path.endsWith('/package.json')) && !WHOLE_REPO_IGNORED_DIR.test(path))
    .sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))
    .slice(0, limit);
}

/** Sui SDK package names used by one package.json. Bad JSON counts as none. */
export function suiDependencies(packageJson: string): string[] {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(packageJson) as Record<string, unknown>;
  } catch {
    return [];
  }
  const found = new Set<string>();
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
    const deps = parsed[field];
    if (!deps || typeof deps !== 'object') continue;
    for (const name of Object.keys(deps as Record<string, unknown>)) {
      if (SUI_SDK_PACKAGES.includes(name) || name.startsWith('@mysten/')) found.add(name);
    }
  }
  return [...found].sort();
}

export interface RepoClassification {
  kind: RepoKind;
  packages: PackageCandidate[];
  /** Sui SDK packages found across the scanned package.json files. */
  suiSdks: string[];
}

/** Sorts a repo into move, fullstack-sui, sui-app or general. Never fails for a missing Move.toml. */
export function classifyRepo(paths: string[], packageJsons: Record<string, string> = {}): RepoClassification {
  const packages = detectMovePackages(paths);
  const sdks = new Set<string>();
  for (const contents of Object.values(packageJsons)) for (const name of suiDependencies(contents)) sdks.add(name);
  const suiSdks = [...sdks].sort();
  if (packages.length > 0) return { kind: suiSdks.length > 0 ? 'fullstack-sui' : 'move', packages, suiSdks };
  return { kind: suiSdks.length > 0 ? 'sui-app' : 'general', packages, suiSdks };
}

/** The Move package Build uses in a whole-repo workspace. Undefined when the repo has none. */
export function detectMovePackageDir(paths: string[]): string | undefined {
  const [best] = detectMovePackages(paths);
  return best ? best.dir : undefined;
}

export const REPO_KIND_LABEL: Record<RepoKind, string> = {
  move: 'Move package',
  'fullstack-sui': 'Full-stack Sui app',
  'sui-app': 'Sui app',
  general: 'General repo',
};

