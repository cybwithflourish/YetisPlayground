// SPDX-License-Identifier: GPL-3.0-only

import { GitHubError, type GitHubClient } from './github-client';
import { commitSha, fetchTreeEntries, mapPool } from './github';
import { changedFiles, gitBlobSha, mergePull, type FileChange } from './git-diff';
import { isEditablePackageFile, selectWholeRepoFiles, type RepoEntry } from './packages';
import type { FileMap, GitLink, Project } from './types';

function repoApi(link: Pick<GitLink, 'owner' | 'repo'>, suffix: string): string {
  return '/repos/' + link.owner + '/' + link.repo + suffix;
}

/** Repo path for a project path. */
export function toRepoPath(link: Pick<GitLink, 'subdir'>, path: string): string {
  return link.subdir ? link.subdir + '/' + path : path;
}

/** Project path for a repo path, or null when the path is outside the tracked folder. */
export function fromRepoPath(link: Pick<GitLink, 'subdir'>, path: string): string | null {
  if (!link.subdir) return path;
  const prefix = link.subdir + '/';
  return path.startsWith(prefix) ? path.slice(prefix.length) : null;
}

/** Remote blobs this project tracks, keyed by project path. */
export function trackedEntries(link: Pick<GitLink, 'subdir' | 'mode'>, entries: RepoEntry[]): Map<string, RepoEntry> {
  const out = new Map<string, RepoEntry>();
  const scoped = link.mode === 'repo' ? selectWholeRepoFiles(entries, link.subdir).files : entries;
  for (const entry of scoped) {
    const path = fromRepoPath(link, entry.path);
    if (path === null) continue;
    if (link.mode === 'contract' && !isEditablePackageFile(path)) continue;
    out.set(path, entry);
  }
  return out;
}

/** Changes since the last import, push or pull. Empty for projects with no GitHub link. */
export function projectChanges(project: Pick<Project, 'files' | 'git'>): FileChange[] {
  if (!project.git) return [];
  return changedFiles(project.git.baseFiles, project.files);
}

export async function branchHead(client: GitHubClient, link: Pick<GitLink, 'owner' | 'repo'>, branch: string): Promise<string> {
  const ref = await client.json<{ object: { sha: string } }>('GET', repoApi(link, '/git/ref/heads/' + encodeURIComponent(branch).replace(/%2F/g, '/')));
  return ref.object.sha;
}

/**
 * The tracked files at a commit. Files whose blob sha matches the base snapshot are reused, so a pull
 * downloads only what changed on GitHub.
 */
export async function remoteFiles(
  client: GitHubClient,
  link: GitLink,
  commit: string,
  onProgress?: (done: number, total: number) => void,
): Promise<FileMap> {
  const entries = await fetchTreeEntries(client, link, commit);
  const tracked = trackedEntries(link, entries);
  const files: FileMap = {};
  const toDownload: [string, RepoEntry][] = [];
  for (const [path, entry] of tracked) {
    const base = link.baseFiles[path];
    if (base !== undefined && entry.sha && (await gitBlobSha(base)) === entry.sha) files[path] = base;
    else toDownload.push([path, entry]);
  }
  let done = 0;
  onProgress?.(0, toDownload.length);
  await mapPool(toDownload, 8, async ([path, entry]) => {
    files[path] = await client.text({ owner: link.owner, repo: link.repo, ref: commit, path: entry.path, sha: entry.sha });
    done += 1;
    onProgress?.(done, toDownload.length);
  });
  return files;
}

export interface TreeChange {
  path: string;
  mode: string;
  type: 'blob';
  content?: string;
  sha?: null;
}

/** Git tree entries for a set of changes. Deletions carry sha null. */
export function treeChanges(link: Pick<GitLink, 'subdir'>, files: FileMap, changes: FileChange[], modes: Map<string, string> = new Map()): TreeChange[] {
  return changes.map((change) => {
    const path = toRepoPath(link, change.path);
    const mode = modes.get(path) ?? '100644';
    if (change.status === 'deleted') return { path, mode, type: 'blob', sha: null };
    return { path, mode, type: 'blob', content: files[change.path] };
  });
}

export interface PushResult {
  git: GitLink;
  commit: string;
  pushed: number;
}

/** Commits every change in one commit and moves the branch to it. Fast-forward only. */
export async function pushChanges(client: GitHubClient, project: Pick<Project, 'files' | 'git'>, message: string): Promise<PushResult> {
  const link = project.git;
  if (!link) throw new Error('Link this project to a GitHub repository first.');
  const text = message.trim();
  if (!text) throw new Error('Write a commit message.');
  const changes = projectChanges(project);
  if (changes.length === 0) throw new Error('Nothing to push. Edit a file first.');

  const head = await branchHead(client, link, link.branch);
  if (head !== link.baseCommit) {
    throw new Error(link.branch + ' has new commits on GitHub. Pull latest, then push.');
  }
  const headCommit = await client.json<{ tree: { sha: string } }>('GET', repoApi(link, '/git/commits/' + head));
  const entries = await fetchTreeEntries(client, link, head);
  const modes = new Map(entries.map((entry) => [entry.path, entry.mode ?? '100644']));
  const tree = await client.json<{ sha: string }>('POST', repoApi(link, '/git/trees'), {
    base_tree: headCommit.tree.sha,
    tree: treeChanges(link, project.files, changes, modes),
  });
  const commit = await client.json<{ sha: string }>('POST', repoApi(link, '/git/commits'), {
    message: text,
    tree: tree.sha,
    parents: [head],
  });
  await client.json('PATCH', repoApi(link, '/git/refs/heads/' + link.branch), { sha: commit.sha, force: false });
  return {
    commit: commit.sha,
    pushed: changes.length,
    git: { ...link, baseCommit: commit.sha, baseFiles: { ...project.files }, syncedAt: Date.now() },
  };
}

export interface PullResult {
  files: FileMap;
  git: GitLink;
  conflicts: string[];
  updated: string[];
  upToDate: boolean;
}

/** Brings in new commits on the branch. Your unpushed edits stay; clashing files get conflict markers. */
export async function pullChanges(
  client: GitHubClient,
  project: Pick<Project, 'files' | 'git'>,
  onProgress?: (done: number, total: number) => void,
): Promise<PullResult> {
  const link = project.git;
  if (!link) throw new Error('Link this project to a GitHub repository first.');
  const head = await branchHead(client, link, link.branch);
  if (head === link.baseCommit) {
    return { files: project.files, git: { ...link, syncedAt: Date.now() }, conflicts: [], updated: [], upToDate: true };
  }
  const remote = await remoteFiles(client, link, head, onProgress);
  const merged = mergePull(link.baseFiles, project.files, remote);
  return {
    files: merged.files,
    conflicts: merged.conflicts,
    updated: merged.updated,
    upToDate: false,
    git: { ...link, baseCommit: head, baseFiles: remote, syncedAt: Date.now() },
  };
}

export interface BranchInfo {
  name: string;
  sha: string;
}

export async function listBranches(client: GitHubClient, link: Pick<GitLink, 'owner' | 'repo'>): Promise<BranchInfo[]> {
  const branches = await client.json<{ name: string; commit: { sha: string } }[]>('GET', repoApi(link, '/branches?per_page=100'));
  return branches.map((branch) => ({ name: branch.name, sha: branch.commit.sha })).sort((a, b) => a.name.localeCompare(b.name));
}

export function branchNameError(name: string): string | null {
  const value = name.trim();
  if (!value) return 'Give the branch a name.';
  if (/[\s~^:?*[\\]|\.\.|@\{|^\/|\/$|\.lock$|^-/.test(value)) return 'Use letters, numbers, dashes, dots and slashes.';
  return null;
}

/** A new branch at the base commit. Your unpushed edits move with you. */
export async function createBranch(client: GitHubClient, link: GitLink, name: string): Promise<GitLink> {
  const error = branchNameError(name);
  if (error) throw new Error(error);
  await client.json('POST', repoApi(link, '/git/refs'), { ref: 'refs/heads/' + name.trim(), sha: link.baseCommit });
  return { ...link, branch: name.trim(), syncedAt: Date.now() };
}

/** Opens another branch. Refuses while there are unpushed edits so nothing is lost. */
export async function switchBranch(
  client: GitHubClient,
  project: Pick<Project, 'files' | 'git'>,
  branch: string,
  onProgress?: (done: number, total: number) => void,
): Promise<{ files: FileMap; git: GitLink }> {
  const link = project.git;
  if (!link) throw new Error('Link this project to a GitHub repository first.');
  const pending = projectChanges(project).length;
  if (pending > 0) throw new Error('Push or discard your ' + pending + ' change' + (pending === 1 ? '' : 's') + ' before switching branches.');
  const head = await branchHead(client, link, branch);
  const files = await remoteFiles(client, link, head, onProgress);
  return { files, git: { ...link, branch, baseCommit: head, baseFiles: files, syncedAt: Date.now() } };
}

export function repoNameError(name: string): string | null {
  const value = name.trim();
  if (!value) return 'Give the repository a name.';
  if (value.length > 100) return 'Use a name under 100 characters.';
  if (!/^[A-Za-z0-9._-]+$/.test(value)) return 'Use letters, numbers, dashes, dots and underscores.';
  if (value === '.' || value === '..') return 'Pick another name.';
  return null;
}

/** A GitHub-friendly repo name from a project name. */
export function suggestRepoName(projectName: string): string {
  const slug = projectName.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return slug.slice(0, 100) || 'yp-project';
}

async function waitForHead(client: GitHubClient, link: Pick<GitLink, 'owner' | 'repo'>, branch: string, sleep: (ms: number) => Promise<void>): Promise<string> {
  let last: unknown;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      return await branchHead(client, link, branch);
    } catch (err) {
      last = err;
      if (!(err instanceof GitHubError) || (err.status !== 404 && err.status !== 409)) throw err;
      await sleep(500 * (attempt + 1));
    }
  }
  throw last instanceof Error ? last : new Error('GitHub did not create the first commit in time. Try again.');
}

/** Creates a repository on your account and pushes every project file as the first commit. */
export async function publishRepository(
  client: GitHubClient,
  project: Pick<Project, 'files'>,
  options: { name: string; private: boolean; description?: string; message?: string; sleep?: (ms: number) => Promise<void> },
): Promise<{ git: GitLink; htmlUrl: string; commit: string }> {
  const error = repoNameError(options.name);
  if (error) throw new Error(error);
  if (Object.keys(project.files).length === 0) throw new Error('Add a file before publishing.');
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  // auto_init gives the repo a first commit. The Git Data API cannot write to an empty repository.
  const created = await client.json<{ name: string; owner: { login: string }; default_branch?: string; html_url: string; private: boolean }>(
    'POST',
    '/user/repos',
    { name: options.name.trim(), private: options.private, description: options.description?.trim() || undefined, auto_init: true },
  );
  const link = { owner: created.owner.login, repo: created.name };
  const branch = created.default_branch || 'main';
  const head = await waitForHead(client, link, branch, sleep);
  const headCommit = await client.json<{ tree: { sha: string } }>('GET', repoApi(link, '/git/commits/' + head));
  const entries: TreeChange[] = Object.entries(project.files).map(([path, content]) => ({ path, mode: '100644', type: 'blob', content }));
  // Drop the README GitHub generated unless the project has its own.
  if (project.files['README.md'] === undefined) entries.push({ path: 'README.md', mode: '100644', type: 'blob', sha: null });
  const tree = await client.json<{ sha: string }>('POST', repoApi(link, '/git/trees'), { base_tree: headCommit.tree.sha, tree: entries });
  const commit = await client.json<{ sha: string }>('POST', repoApi(link, '/git/commits'), {
    message: options.message?.trim() || 'Initial commit from yp.',
    tree: tree.sha,
    parents: [head],
  });
  await client.json('PATCH', repoApi(link, '/git/refs/heads/' + branch), { sha: commit.sha, force: false });
  return {
    htmlUrl: created.html_url,
    commit: commit.sha,
    git: {
      ...link,
      branch,
      mode: 'repo',
      baseCommit: commit.sha,
      baseFiles: { ...project.files },
      syncedAt: Date.now(),
      private: created.private,
    },
  };
}

/** Links an older GitHub import (made before Git sync) to its repo, so edits show as changes. */
export async function linkExistingImport(
  client: GitHubClient,
  project: Pick<Project, 'origin' | 'workspace'>,
  owner: string,
  repo: string,
): Promise<GitLink> {
  const branch = project.origin?.rev || 'main';
  const head = await commitSha(client, { owner, repo }, branch);
  const link: GitLink = {
    owner,
    repo,
    branch,
    subdir: project.workspace ? undefined : project.origin?.subdir,
    mode: project.workspace ? 'repo' : 'contract',
    baseCommit: head,
    baseFiles: {},
    syncedAt: Date.now(),
  };
  const files = await remoteFiles(client, link, head);
  return { ...link, baseFiles: files };
}

export function commitUrl(link: Pick<GitLink, 'owner' | 'repo'>, sha: string): string {
  return 'https://github.com/' + link.owner + '/' + link.repo + '/commit/' + sha;
}

export function branchUrl(link: Pick<GitLink, 'owner' | 'repo' | 'branch'>): string {
  return 'https://github.com/' + link.owner + '/' + link.repo + '/tree/' + link.branch.split('/').map(encodeURIComponent).join('/');
}
