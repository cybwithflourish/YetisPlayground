// SPDX-License-Identifier: GPL-3.0-only

import {
  detectMovePackages,
  nearestPackageDir,
  packageNameFromToml,
  parseGitHubUrl,
  treeRefCandidates,
  type GitHubLocation,
  type PackageCandidate,
} from './packages';
import type { FileMap, ProjectOrigin } from './types';

const MAX_TREE_ENTRIES = 20000;
const MAX_FILES = 80;
const MAX_BYTES = 1_500_000;

interface GitTreeEntry {
  path: string;
  type: string;
}

export interface ResolvedRepo {
  owner: string;
  repo: string;
  ref: string;
  path?: string;
}

export interface GitHubScan {
  location: ResolvedRepo;
  packages: PackageCandidate[];
  /** Set when the URL already pointed at one package. */
  selectedDir?: string;
}

async function githubJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: { Accept: 'application/vnd.github+json' },
  });
  if (response.status === 403 || response.status === 429) {
    throw new Error('GitHub rate limit reached. Wait a bit, or import the folder from your computer.');
  }
  if (response.status === 404) throw new Error('GitHub could not find that repository.');
  if (!response.ok) throw new Error(`GitHub request failed (${response.status}).`);
  return response.json() as Promise<T>;
}

function repoUrl(location: Pick<GitHubLocation, 'owner' | 'repo'>, suffix: string): string {
  return `https://api.github.com/repos/${location.owner}/${location.repo}${suffix}`;
}

export async function resolveGitHubLocation(location: GitHubLocation): Promise<ResolvedRepo> {
  if (!location.tree) {
    const repo = await githubJson<{ default_branch: string }>(repoUrl(location, ''));
    return { owner: location.owner, repo: location.repo, ref: repo.default_branch };
  }

  const candidates = treeRefCandidates(location.tree.kind, location.tree.segments);
  for (const candidate of candidates) {
    const response = await fetch(repoUrl(location, `/commits/${encodeURIComponent(candidate.ref)}`), {
      method: 'GET',
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (response.status === 403 || response.status === 429) {
      throw new Error('GitHub rate limit reached. Wait a bit, or import the folder from your computer.');
    }
    if (response.ok) {
      return { owner: location.owner, repo: location.repo, ref: candidate.ref, path: candidate.path };
    }
    if (response.status !== 404) {
      throw new Error(`GitHub request failed (${response.status}).`);
    }
  }

  throw new Error('GitHub could not find that branch.');
}

async function fetchTree(location: ResolvedRepo): Promise<string[]> {
  const data = await githubJson<{ truncated?: boolean; tree?: GitTreeEntry[] }>(
    repoUrl(location, `/git/trees/${encodeURIComponent(location.ref)}?recursive=1`),
  );
  const tree = data.tree ?? [];
  if (data.truncated || tree.length > MAX_TREE_ENTRIES) {
    throw new Error('That repository is too large to scan. Paste a URL that points at the Move package folder.');
  }
  return tree.filter((entry) => entry.type === 'blob').map((entry) => entry.path);
}

export async function scanGitHubRepo(input: string): Promise<GitHubScan> {
  const parsed = parseGitHubUrl(input);
  if (!parsed) throw new Error('Paste a github.com repository or folder URL.');
  const location = await resolveGitHubLocation(parsed);
  const paths = await fetchTree(location);

  if (location.path) {
    const dir = nearestPackageDir(paths, location.path);
    if (dir !== null) {
      const candidate = detectMovePackages(paths, dir).find((item) => item.dir === dir);
      if (candidate) return { location, packages: [candidate], selectedDir: dir };
    }
    const packages = detectMovePackages(paths);
    if (packages.length === 0) throw new Error('No Move.toml was found in that repository.');
    return { location, packages };
  }

  const packages = detectMovePackages(paths);
  if (packages.length === 0) {
    throw new Error('No Move.toml was found. This repository does not look like a Move project.');
  }
  return { location, packages, selectedDir: packages.length === 1 ? packages[0].dir : undefined };
}

export async function downloadGitHubPackage(scan: GitHubScan, packageDir: string): Promise<{
  name: string;
  files: FileMap;
  origin: ProjectOrigin;
}> {
  const candidate = scan.packages.find((item) => item.dir === packageDir);
  if (!candidate) throw new Error('Pick a Move package from the list.');

  const prefix = packageDir ? `${packageDir}/` : '';
  const paths = await fetchTree(scan.location);
  const filesToGet = paths.filter((path) => {
    if (prefix && !path.startsWith(prefix)) return false;
    const relative = prefix ? path.slice(prefix.length) : path;
    if (relative === 'Move.toml' || relative === 'Move.lock' || relative === 'Published.toml') return true;
    return /^(sources|tests|examples|scripts)\/.+\.move$/.test(relative);
  });

  if (!filesToGet.some((path) => path === `${prefix}Move.toml`)) {
    throw new Error('The selected folder has no Move.toml.');
  }
  if (filesToGet.length > MAX_FILES) {
    throw new Error(`That package has ${filesToGet.length} files. The limit is ${MAX_FILES}.`);
  }

  const files: FileMap = {};
  let bytes = 0;
  await mapPool(filesToGet, 8, async (path) => {
    const rawPath = path.split('/').map(encodeURIComponent).join('/');
    const ref = scan.location.ref.split('/').map(encodeURIComponent).join('/');
    const rawUrl = `https://raw.githubusercontent.com/${scan.location.owner}/${scan.location.repo}/${ref}/${rawPath}`;
    const response = await fetch(rawUrl);
    if (!response.ok) throw new Error(`Could not download ${path} (${response.status}).`);
    const text = await response.text();
    bytes += text.length;
    if (bytes > MAX_BYTES) throw new Error('That package is larger than 1.5 MB. Import a smaller package.');
    files[prefix ? path.slice(prefix.length) : path] = text;
  });

  return {
    name: packageNameFromToml(files['Move.toml'] ?? '') ?? candidate.label,
    files,
    origin: {
      kind: 'github',
      git: `https://github.com/${scan.location.owner}/${scan.location.repo}`,
      rev: scan.location.ref,
      subdir: packageDir || undefined,
    },
  };
}

async function mapPool<T>(items: T[], size: number, worker: (item: T) => Promise<void>) {
  let index = 0;
  async function run() {
    while (index < items.length) {
      const current = items[index];
      index += 1;
      await worker(current);
    }
  }
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, () => run()));
}
