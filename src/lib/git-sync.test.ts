// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { changedFiles, conflictText, diffHunks, gitBlobSha, lineDiff, mergePull } from './git-diff';
import type { GitHubClient } from './github-client';
import {
  branchNameError,
  createBranch,
  fromRepoPath,
  projectChanges,
  publishRepository,
  pullChanges,
  pushChanges,
  repoNameError,
  suggestRepoName,
  switchBranch,
  toRepoPath,
  trackedEntries,
  treeChanges,
} from './git-sync';
import type { FileMap, GitLink } from './types';

describe('git diff', () => {
  it('lists added, modified and deleted files with line counts', () => {
    const changes = changedFiles({ a: '1\n2\n', b: 'x\n', c: 'gone\n' }, { a: '1\n3\n', b: 'x\n', d: 'new\nfile\n' });
    assert.deepEqual(changes, [
      { path: 'a', status: 'modified', additions: 1, deletions: 1 },
      { path: 'c', status: 'deleted', additions: 0, deletions: 1 },
      { path: 'd', status: 'added', additions: 2, deletions: 0 },
    ]);
  });

  it('produces a line diff with old and new line numbers', () => {
    const lines = lineDiff('a\nb\nc\nd\n', 'a\nB\nc\nd\ne\n');
    assert.deepEqual(lines.map((line) => line.kind + ':' + line.text), ['same:a', 'del:b', 'add:B', 'same:c', 'same:d', 'add:e']);
    assert.equal(lines.find((line) => line.text === 'e')?.newLine, 5);
  });

  it('groups changes into hunks with context', () => {
    const before = Array.from({ length: 30 }, (_, index) => 'line ' + index).join('\n');
    const after = before.replace('line 2\n', 'line two\n').replace('line 27', 'line twenty-seven');
    const hunks = diffHunks(lineDiff(before, after), 2);
    assert.equal(hunks.length, 2);
  });

  it('merges a pull three ways and marks clashes', () => {
    const merged = mergePull(
      { same: '1', mine: '1', theirs: '1', both: '1', gone: '1' },
      { same: '1', mine: '2', theirs: '1', both: 'mine', gone: '1', added: 'new' },
      { same: '1', mine: '1', theirs: '3', both: 'theirs' },
    );
    assert.equal(merged.files.mine, '2');
    assert.equal(merged.files.theirs, '3');
    assert.equal(merged.files.both, conflictText('mine', 'theirs'));
    assert.equal(merged.files.gone, undefined);
    assert.equal(merged.files.added, 'new');
    assert.deepEqual(merged.conflicts, ['both']);
  });

  it('computes the same blob sha as git', async () => {
    // printf 'hello\n' | git hash-object --stdin
    assert.equal(await gitBlobSha('hello\n'), 'ce013625030ba8dba906f756967f9e9ca394464a');
  });
});

describe('git paths', () => {
  it('maps project paths to a repo subfolder and back', () => {
    assert.equal(toRepoPath({ subdir: 'contracts/kit' }, 'sources/a.move'), 'contracts/kit/sources/a.move');
    assert.equal(fromRepoPath({ subdir: 'contracts/kit' }, 'web/x.ts'), null);
    assert.equal(fromRepoPath({}, 'web/x.ts'), 'web/x.ts');
  });

  it('tracks only package files in contract mode', () => {
    const entries = [{ path: 'contracts/kit/Move.toml' }, { path: 'contracts/kit/sources/a.move' }, { path: 'contracts/kit/README.md' }, { path: 'web/a.ts' }];
    assert.deepEqual([...trackedEntries({ subdir: 'contracts/kit', mode: 'contract' }, entries).keys()], ['Move.toml', 'sources/a.move']);
    assert.equal(trackedEntries({ mode: 'repo' }, entries).size, 4);
  });

  it('builds tree entries with deletions as sha null and keeps file modes', () => {
    const entries = treeChanges({ subdir: 'pkg' }, { 'a.move': 'x' }, [
      { path: 'a.move', status: 'modified', additions: 1, deletions: 1 },
      { path: 'b.move', status: 'deleted', additions: 0, deletions: 1 },
    ], new Map([['pkg/a.move', '100755']]));
    assert.deepEqual(entries, [
      { path: 'pkg/a.move', mode: '100755', type: 'blob', content: 'x' },
      { path: 'pkg/b.move', mode: '100644', type: 'blob', sha: null },
    ]);
  });

  it('validates names', () => {
    assert.equal(repoNameError('my-repo'), null);
    assert.ok(repoNameError('bad name'));
    assert.equal(branchNameError('feature/git-panel'), null);
    assert.ok(branchNameError('bad..name'));
    assert.equal(suggestRepoName('My Sui App!'), 'my-sui-app');
  });
});

/** An in-memory GitHub that understands the Git Data API calls Git sync makes. */
function memoryGitHub(initial: FileMap, branch = 'main') {
  const commits = new Map<string, { files: FileMap; parent?: string }>([['c0', { files: { ...initial } }]]);
  const trees = new Map<string, FileMap>([['t-c0', { ...initial }]]);
  const refs = new Map<string, string>([[branch, 'c0']]);
  const calls: string[] = [];
  let counter = 0;
  const shaCache = new Map<string, string>();
  const blobSha = async (text: string) => {
    if (!shaCache.has(text)) shaCache.set(text, await gitBlobSha(text));
    return shaCache.get(text)!;
  };
  const filesAt = (sha: string): FileMap => commits.get(sha)?.files ?? trees.get(sha) ?? {};
  let owner = 'acme';
  let repo = 'kit';

  const client: GitHubClient = {
    kind: 'token',
    async json<T>(method: string, path: string, body?: unknown) {
      calls.push(method + ' ' + path);
      const prefix = '/repos/' + owner + '/' + repo;
      const b = body as Record<string, unknown>;
      if (method === 'POST' && path === '/user/repos') {
        repo = String(b.name);
        owner = 'me';
        commits.clear();
        commits.set('c0', { files: { 'README.md': '# ' + repo } });
        refs.clear();
        refs.set('main', 'c0');
        return { name: repo, owner: { login: owner }, default_branch: 'main', html_url: 'https://github.com/me/' + repo, private: b.private } as T;
      }
      if (!path.startsWith(prefix)) throw new Error('unexpected ' + path);
      const rest = path.slice(prefix.length);
      if (method === 'GET' && rest.startsWith('/git/ref/heads/')) {
        const name = rest.slice('/git/ref/heads/'.length);
        const sha = refs.get(name);
        if (!sha) throw Object.assign(new Error('missing'), { status: 404 });
        return { object: { sha } } as T;
      }
      if (method === 'GET' && rest.startsWith('/commits/')) return { sha: refs.get(decodeURIComponent(rest.slice(9))) } as T;
      if (method === 'GET' && rest.startsWith('/git/commits/')) return { tree: { sha: 't-' + rest.slice(13) } } as T;
      if (method === 'GET' && rest.startsWith('/git/trees/')) {
        const sha = decodeURIComponent(rest.slice(11).split('?')[0]);
        const files = filesAt(sha);
        const tree = await Promise.all(Object.entries(files).map(async ([p, text]) => ({ path: p, type: 'blob', size: text.length, sha: await blobSha(text), mode: '100644' })));
        return { tree } as T;
      }
      if (method === 'POST' && rest === '/git/trees') {
        const base = { ...filesAt(String(b.base_tree).replace(/^t-/, '')) };
        for (const entry of b.tree as { path: string; content?: string; sha?: null }[]) {
          if (entry.sha === null) delete base[entry.path];
          else base[entry.path] = entry.content ?? '';
        }
        counter += 1;
        const sha = 'tree' + counter;
        trees.set(sha, base);
        return { sha } as T;
      }
      if (method === 'POST' && rest === '/git/commits') {
        counter += 1;
        const sha = 'c' + counter;
        commits.set(sha, { files: trees.get(String(b.tree)) ?? {}, parent: (b.parents as string[])[0] });
        return { sha } as T;
      }
      if (method === 'PATCH' && rest.startsWith('/git/refs/heads/')) {
        const name = rest.slice('/git/refs/heads/'.length);
        const next = String(b.sha);
        if (commits.get(next)?.parent !== refs.get(name)) throw Object.assign(new Error('not a fast forward'), { status: 422 });
        refs.set(name, next);
        return {} as T;
      }
      if (method === 'POST' && rest === '/git/refs') {
        refs.set(String(b.ref).replace('refs/heads/', ''), String(b.sha));
        return {} as T;
      }
      throw new Error('unexpected ' + method + ' ' + path);
    },
    async text({ ref, path }) {
      calls.push('TEXT ' + path);
      return filesAt(ref)[path];
    },
  };

  /** Someone else pushes to the branch. */
  const pushRemote = (name: string, change: FileMap) => {
    const parent = refs.get(name)!;
    counter += 1;
    const sha = 'c' + counter;
    commits.set(sha, { files: { ...commits.get(parent)!.files, ...change }, parent });
    refs.set(name, sha);
  };
  return { client, calls, refs, commits, pushRemote, filesOf: (name: string) => commits.get(refs.get(name)!)!.files };
}

function link(base: FileMap, extra: Partial<GitLink> = {}): GitLink {
  return { owner: 'acme', repo: 'kit', branch: 'main', mode: 'repo', baseCommit: 'c0', baseFiles: { ...base }, syncedAt: 0, ...extra };
}

describe('git sync', () => {
  const base = { 'Move.toml': '[package]\n', 'sources/a.move': 'module a::a {}\n', 'README.md': 'hi\n' };

  it('pushes added, modified and deleted files as one commit', async () => {
    const hub = memoryGitHub(base);
    const files = { 'Move.toml': '[package]\nname = "a"\n', 'sources/a.move': 'module a::a {}\n', 'sources/b.move': 'module a::b {}\n' };
    const project = { files, git: link(base) };
    assert.equal(projectChanges(project).length, 3);
    const result = await pushChanges(hub.client, project, 'feat: update package');
    assert.equal(result.pushed, 3);
    assert.deepEqual(hub.filesOf('main'), files);
    assert.equal(hub.calls.filter((call) => call.startsWith('POST') && call.endsWith('/git/commits')).length, 1);
    assert.equal(result.git.baseCommit, hub.refs.get('main'));
    assert.equal(projectChanges({ files, git: result.git }).length, 0);
  });

  it('refuses to push when the branch moved and pull merges it in', async () => {
    const hub = memoryGitHub(base);
    hub.pushRemote('main', { 'README.md': 'from github\n' });
    const project = { files: { ...base, 'sources/a.move': 'module a::a { }\n' }, git: link(base) };
    await assert.rejects(pushChanges(hub.client, project, 'x'), /Pull latest/);
    const pulled = await pullChanges(hub.client, project);
    assert.equal(pulled.files['README.md'], 'from github\n');
    assert.equal(pulled.files['sources/a.move'], 'module a::a { }\n');
    assert.deepEqual(pulled.conflicts, []);
    // Unchanged files reuse the base copy, so only README.md is downloaded.
    assert.deepEqual(hub.calls.filter((call) => call.startsWith('TEXT')), ['TEXT README.md']);
    const pushed = await pushChanges(hub.client, { files: pulled.files, git: pulled.git }, 'fix: spacing');
    assert.equal(hub.filesOf('main')['sources/a.move'], 'module a::a { }\n');
    assert.equal(pushed.pushed, 1);
  });

  it('marks conflicts when both sides changed a file', async () => {
    const hub = memoryGitHub(base);
    hub.pushRemote('main', { 'README.md': 'theirs\n' });
    const pulled = await pullChanges(hub.client, { files: { ...base, 'README.md': 'mine\n' }, git: link(base) });
    assert.deepEqual(pulled.conflicts, ['README.md']);
    assert.match(pulled.files['README.md'], /<<<<<<< yours\nmine\n=======\ntheirs\n>>>>>>> github/);
  });

  it('says up to date when nothing changed', async () => {
    const hub = memoryGitHub(base);
    const pulled = await pullChanges(hub.client, { files: base, git: link(base) });
    assert.equal(pulled.upToDate, true);
  });

  it('pushes a contract-only project into its repo folder', async () => {
    const repo = { 'contracts/kit/Move.toml': '[package]\n', 'contracts/kit/sources/a.move': 'old\n', 'web/app.ts': 'keep\n' };
    const hub = memoryGitHub(repo);
    const local = { 'Move.toml': '[package]\n', 'sources/a.move': 'old\n' };
    await pushChanges(hub.client, { files: { ...local, 'sources/a.move': 'new\n' }, git: link(local, { subdir: 'contracts/kit', mode: 'contract' }) }, 'edit');
    assert.equal(hub.filesOf('main')['contracts/kit/sources/a.move'], 'new\n');
    assert.equal(hub.filesOf('main')['web/app.ts'], 'keep\n');
  });

  it('creates and switches branches, refusing a switch with pending edits', async () => {
    const hub = memoryGitHub(base);
    const created = await createBranch(hub.client, link(base), 'feature/x');
    assert.equal(created.branch, 'feature/x');
    hub.pushRemote('feature/x', { 'README.md': 'feature\n' });
    await assert.rejects(switchBranch(hub.client, { files: { ...base, 'README.md': 'edit\n' }, git: link(base) }, 'feature/x'), /before switching/);
    const switched = await switchBranch(hub.client, { files: base, git: link(base) }, 'feature/x');
    assert.equal(switched.files['README.md'], 'feature\n');
    assert.equal(switched.git.branch, 'feature/x');
  });

  it('publishes a project as a new repository with exactly its files', async () => {
    const hub = memoryGitHub({});
    const files = { 'Move.toml': '[package]\n', 'sources/a.move': 'module a::a {}\n' };
    const published = await publishRepository(hub.client, { files }, { name: 'my-kit', private: true, sleep: async () => {} });
    assert.equal(published.git.owner, 'me');
    assert.equal(published.git.repo, 'my-kit');
    assert.equal(published.git.private, true);
    assert.deepEqual(hub.filesOf('main'), files);
    assert.equal(projectChanges({ files, git: published.git }).length, 0);
  });
});
