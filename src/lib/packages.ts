// SPDX-License-Identifier: GPL-3.0-only

import type { FileMap, NetworkName, ProjectOrigin } from './types';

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
