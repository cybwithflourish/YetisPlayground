// SPDX-License-Identifier: GPL-3.0-only

import { anonymousClient, GitHubError, type GitHubClient } from './github-client';
import {
  classifyRepo,
  detectMovePackageDir,
  detectMovePackages,
  isEditablePackageFile,
  nearestPackageDir,
  packageJsonPaths,
  packageNameFromToml,
  parseGitHubUrl,
  selectWholeRepoFiles,
  treeRefCandidates,
  wholeRepoLimitError,
  type GitHubLocation,
  type PackageCandidate,
  type RepoEntry,
  type WholeRepoSelection,
} from './packages';
import type { FileMap, GitLink, ProjectOrigin, RepoKind } from './types';

const MAX_TREE_ENTRIES = 20000;
const MAX_FILES = 80;
const MAX_BYTES = 1_500_000;

interface GitTreeEntry {
  path: string;
  type: string;
  sha?: string;
  size?: number;
  mode?: string;
}

export interface ResolvedRepo {
  owner: string;
  repo: string;
  ref: string;
  path?: string;
}

export interface GitHubScan {
  location: ResolvedRepo;
  /** Commit the scan read. Imports download from this commit so files match the tree. */
  commit: string;
  /** Every blob in the repo, with size and sha. */
  entries: RepoEntry[];
  kind: RepoKind;
  suiSdks: string[];
  packages: PackageCandidate[];
  /** Set when the URL already pointed at one package. */
  selectedDir?: string;
  /** What a whole-repo import would download. */
  wholeRepo: WholeRepoSelection;
  /** Why a whole-repo import is over the limits. Null when it fits. */
  wholeRepoError: string | null;
}

function repoPath(location: Pick<GitHubLocation, 'owner' | 'repo'>, suffix: string): string {
  return '/repos/' + location.owner + '/' + location.repo + suffix;
}

export async function resolveGitHubLocation(location: GitHubLocation, client: GitHubClient = anonymousClient()): Promise<ResolvedRepo> {
  if (!location.tree) {
    const repo = await client.json<{ default_branch: string }>('GET', repoPath(location, ''));
    return { owner: location.owner, repo: location.repo, ref: repo.default_branch };
  }

  const candidates = treeRefCandidates(location.tree.kind, location.tree.segments);
  for (const candidate of candidates) {
    try {
      await client.json('GET', repoPath(location, '/commits/' + encodeURIComponent(candidate.ref)));
      return { owner: location.owner, repo: location.repo, ref: candidate.ref, path: candidate.path };
    } catch (err) {
      if (err instanceof GitHubError && (err.status === 404 || err.status === 422)) continue;
      throw err;
    }
  }

  throw new Error('GitHub could not find that branch.');
}

export async function commitSha(client: GitHubClient, location: Pick<ResolvedRepo, 'owner' | 'repo'>, ref: string): Promise<string> {
  const commit = await client.json<{ sha: string }>('GET', repoPath(location, '/commits/' + encodeURIComponent(ref)));
  return commit.sha;
}

/** Every blob at a commit or ref. */
export async function fetchTreeEntries(client: GitHubClient, location: Pick<ResolvedRepo, 'owner' | 'repo'>, ref: string): Promise<(RepoEntry & { mode?: string })[]> {
  const data = await client.json<{ truncated?: boolean; tree?: GitTreeEntry[] }>(
    'GET',
    repoPath(location, '/git/trees/' + encodeURIComponent(ref) + '?recursive=1'),
  );
  const tree = data.tree ?? [];
  if (data.truncated || tree.length > MAX_TREE_ENTRIES) {
    throw new Error('That repository is too large to scan. Paste a URL that points at a folder inside it.');
  }
  return tree
    .filter((entry) => entry.type === 'blob')
    .map((entry) => ({ path: entry.path, size: entry.size, sha: entry.sha, mode: entry.mode }));
}

export async function mapPool<T>(items: T[], size: number, worker: (item: T, index: number) => Promise<void>) {
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next;
      next += 1;
      await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, () => run()));
}

export async function scanGitHubRepo(input: string, client: GitHubClient = anonymousClient()): Promise<GitHubScan> {
  const parsed = parseGitHubUrl(input);
  if (!parsed) throw new Error('Paste a github.com repository or folder URL.');
  const location = await resolveGitHubLocation(parsed, client);
  const commit = await commitSha(client, location, location.ref);
  const entries = await fetchTreeEntries(client, location, commit);
  const paths = entries.map((entry) => entry.path);

  // package.json files say whether a repo without Move is still a Sui app.
  const manifests: Record<string, string> = {};
  const bySha = new Map(entries.map((entry) => [entry.path, entry.sha]));
  await mapPool(packageJsonPaths(paths), 6, async (path) => {
    try {
      manifests[path] = await client.text({ owner: location.owner, repo: location.repo, ref: commit, path, sha: bySha.get(path) });
    } catch {
      // An unreadable package.json only weakens the guess.
    }
  });
  const classification = classifyRepo(paths, manifests);
  const wholeRepo = selectWholeRepoFiles(entries);
  const base = {
    location,
    commit,
    entries,
    kind: classification.kind,
    suiSdks: classification.suiSdks,
    wholeRepo,
    wholeRepoError: wholeRepoLimitError(wholeRepo),
  };

  if (location.path) {
    const dir = nearestPackageDir(paths, location.path);
    if (dir !== null) {
      const candidate = detectMovePackages(paths, dir).find((item) => item.dir === dir);
      if (candidate) return { ...base, packages: classification.packages, selectedDir: dir };
    }
  }

  const packages = classification.packages;
  return { ...base, packages, selectedDir: packages.length === 1 ? packages[0].dir : undefined };
}

export interface ImportedRepo {
  name: string;
  files: FileMap;
  origin: ProjectOrigin;
  git: GitLink;
  workspace?: RepoKind;
  movePackageDir?: string;
}

export type ImportProgress = (done: number, total: number) => void;

/** Contract only: the Move package files of one folder, re-rooted at Move.toml. */
export async function downloadGitHubPackage(
  scan: GitHubScan,
  packageDir: string,
  client: GitHubClient = anonymousClient(),
  onProgress?: ImportProgress,
): Promise<ImportedRepo> {
  const candidate = scan.packages.find((item) => item.dir === packageDir);
  if (!candidate) throw new Error('Pick a Move package from the list.');

  const prefix = packageDir ? packageDir + '/' : '';
  const toGet = scan.entries.filter((entry) => {
    if (prefix && !entry.path.startsWith(prefix)) return false;
    return isEditablePackageFile(prefix ? entry.path.slice(prefix.length) : entry.path);
  });

  if (!toGet.some((entry) => entry.path === prefix + 'Move.toml')) {
    throw new Error('The selected folder has no Move.toml.');
  }
  if (toGet.length > MAX_FILES) {
    throw new Error('That package has ' + toGet.length + ' files. The limit is ' + MAX_FILES + '. Import the whole repo instead.');
  }

  const files = await downloadEntries(scan, toGet, client, onProgress, MAX_BYTES, 'That package is larger than 1.5\u00a0MB. Import the whole repo instead.');
  const rooted: FileMap = {};
  for (const [path, text] of Object.entries(files)) rooted[prefix ? path.slice(prefix.length) : path] = text;

  return {
    name: packageNameFromToml(rooted['Move.toml'] ?? '') ?? candidate.label,
    files: rooted,
    origin: {
      kind: 'github',
      git: 'https://github.com/' + scan.location.owner + '/' + scan.location.repo,
      rev: scan.location.ref,
      subdir: packageDir || undefined,
    },
    git: {
      owner: scan.location.owner,
      repo: scan.location.repo,
      branch: scan.location.ref,
      subdir: packageDir || undefined,
      mode: 'contract',
      baseCommit: scan.commit,
      baseFiles: { ...rooted },
      syncedAt: Date.now(),
    },
  };
}

/** Whole repo: every text and source file, with the Move package folder picked for Build. */
export async function downloadGitHubRepo(
  scan: GitHubScan,
  options: { movePackageDir?: string; client?: GitHubClient; onProgress?: ImportProgress } = {},
): Promise<ImportedRepo> {
  if (scan.wholeRepoError) throw new Error(scan.wholeRepoError);
  const client = options.client ?? anonymousClient();
  const files = await downloadEntries(scan, scan.wholeRepo.files, client, options.onProgress);
  const paths = Object.keys(files);
  const movePackageDir = options.movePackageDir !== undefined && files[options.movePackageDir ? options.movePackageDir + '/Move.toml' : 'Move.toml'] !== undefined
    ? options.movePackageDir
    : detectMovePackageDir(paths);
  return {
    name: scan.location.repo,
    files,
    origin: {
      kind: 'github',
      git: 'https://github.com/' + scan.location.owner + '/' + scan.location.repo,
      rev: scan.location.ref,
      subdir: movePackageDir || undefined,
    },
    git: {
      owner: scan.location.owner,
      repo: scan.location.repo,
      branch: scan.location.ref,
      mode: 'repo',
      baseCommit: scan.commit,
      baseFiles: { ...files },
      syncedAt: Date.now(),
    },
    workspace: scan.kind,
    movePackageDir,
  };
}

async function downloadEntries(
  scan: Pick<GitHubScan, 'location' | 'commit'>,
  entries: RepoEntry[],
  client: GitHubClient,
  onProgress?: ImportProgress,
  maxBytes = Number.POSITIVE_INFINITY,
  tooLarge = 'That repository is too large to import.',
): Promise<FileMap> {
  const files: FileMap = {};
  let bytes = 0;
  let done = 0;
  onProgress?.(0, entries.length);
  await mapPool(entries, 8, async (entry) => {
    const text = await client.text({ owner: scan.location.owner, repo: scan.location.repo, ref: scan.commit, path: entry.path, sha: entry.sha });
    bytes += text.length;
    if (bytes > maxBytes) throw new Error(tooLarge);
    files[entry.path] = text;
    done += 1;
    onProgress?.(done, entries.length);
  });
  return files;
}

export interface GitHubRepoSummary {
  id: number;
  name: string;
  fullName: string;
  owner: string;
  description: string | null;
  private: boolean;
  defaultBranch: string;
  updatedAt: string;
  language: string | null;
  htmlUrl: string;
}

/** Lists repositories the signed-in GitHub account can access, most recently updated first. */
export async function listUserRepos(client: GitHubClient): Promise<GitHubRepoSummary[]> {
  const items = await client.json<
    Array<{
      id: number;
      name: string;
      full_name: string;
      owner: { login: string };
      description?: string | null;
      private: boolean;
      default_branch: string;
      updated_at: string;
      language?: string | null;
      html_url: string;
    }>
  >('GET', '/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member');
  return items.map((item) => ({
    id: item.id,
    name: item.name,
    fullName: item.full_name,
    owner: item.owner.login,
    description: item.description ?? null,
    private: Boolean(item.private),
    defaultBranch: item.default_branch,
    updatedAt: item.updated_at,
    language: item.language ?? null,
    htmlUrl: item.html_url,
  }));
}
