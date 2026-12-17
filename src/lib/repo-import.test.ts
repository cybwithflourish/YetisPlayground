// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GitHubClient } from './github-client';
import { downloadGitHubPackage, downloadGitHubRepo, listUserRepos, scanGitHubRepo } from './github';
import {
  WHOLE_REPO_MAX_FILES,
  classifyRepo,
  detectMovePackageDir,
  selectWholeRepoFiles,
  suiDependencies,
  wholeRepoLimitError,
  wholeRepoSkipReason,
} from './packages';
import { hasMovePackage, mapDiagnosticsToProject, moveBuildFiles } from './workspace';

const SUIOUTKIT = [
  'README.md',
  'package.json',
  'contracts/suioutkit/Move.toml',
  'contracts/suioutkit/sources/kit.move',
  'contracts/suioutkit/tests/kit_tests.move',
  'contracts/suioutkit/build/suioutkit/bytecode_modules/kit.mv',
  'sdk/package.json',
  'sdk/src/index.ts',
  'backend/Dockerfile',
  'backend/src/server.ts',
  'demo/index.html',
  'website/astro.config.mjs',
  'website/public/logo.png',
  'docs/intro.md',
  'node_modules/left-pad/index.js',
];

describe('repo classification', () => {
  it('reads Sui SDKs from any dependency field', () => {
    assert.deepEqual(suiDependencies(JSON.stringify({ dependencies: { react: '1', '@mysten/sui': '1' }, devDependencies: { '@mysten/dapp-kit': '1' } })), ['@mysten/dapp-kit', '@mysten/sui']);
    assert.deepEqual(suiDependencies('{not json'), []);
  });

  it('is move when Move.toml exists and no Sui SDK is used', () => {
    const result = classifyRepo(['Move.toml', 'sources/a.move'], { 'package.json': '{"dependencies":{"react":"1"}}' });
    assert.equal(result.kind, 'move');
    assert.equal(result.packages[0].dir, '');
  });

  it('is fullstack-sui when Move.toml and a Sui SDK are both there', () => {
    const result = classifyRepo(SUIOUTKIT, { 'sdk/package.json': '{"dependencies":{"@mysten/sui":"^1"}}' });
    assert.equal(result.kind, 'fullstack-sui');
    assert.deepEqual(result.suiSdks, ['@mysten/sui']);
  });

  it('is sui-app with no Move.toml but a Sui SDK', () => {
    const result = classifyRepo(['package.json', 'src/App.tsx'], { 'package.json': '{"dependencies":{"@mysten/dapp-kit":"1","@mysten/zklogin":"1"}}' });
    assert.equal(result.kind, 'sui-app');
    assert.equal(result.packages.length, 0);
  });

  it('is general for anything else, without throwing', () => {
    const result = classifyRepo(['index.js', 'package.json'], { 'package.json': '{"dependencies":{"express":"4"}}' });
    assert.equal(result.kind, 'general');
  });
});

describe('whole-repo filtering', () => {
  it('skips binaries, build output, node_modules and big lockfiles', () => {
    assert.equal(wholeRepoSkipReason({ path: 'website/public/logo.png' }), 'binary');
    assert.equal(wholeRepoSkipReason({ path: 'pkg/build/x.mv' }), 'ignored-folder');
    assert.equal(wholeRepoSkipReason({ path: '.next/server/page.js' }), 'ignored-folder');
    assert.equal(wholeRepoSkipReason({ path: 'node_modules/a/index.js' }), 'ignored-folder');
    assert.equal(wholeRepoSkipReason({ path: 'package-lock.json', size: 900_000 }), 'lockfile');
    assert.equal(wholeRepoSkipReason({ path: 'package-lock.json', size: 20_000 }), null);
    assert.equal(wholeRepoSkipReason({ path: 'data/dump.json', size: 2_000_000 }), 'too-large');
    assert.equal(wholeRepoSkipReason({ path: 'contracts/x/Move.lock', size: 100 }), null);
    assert.equal(wholeRepoSkipReason({ path: 'Dockerfile' }), null);
  });

  it('keeps every source file of a monorepo', () => {
    const selection = selectWholeRepoFiles(SUIOUTKIT.map((path) => ({ path, size: 100 })));
    const paths = selection.files.map((entry) => entry.path);
    assert.ok(paths.includes('sdk/src/index.ts'));
    assert.ok(paths.includes('backend/Dockerfile'));
    assert.ok(paths.includes('contracts/suioutkit/sources/kit.move'));
    assert.ok(!paths.some((path) => path.includes('node_modules') || path.endsWith('.png') || path.includes('/build/')));
    assert.equal(selection.skipped.binary, 1);
    assert.equal(selection.skipped['ignored-folder'], 2);
  });

  it('explains when a repo is over the limits', () => {
    const files = Array.from({ length: WHOLE_REPO_MAX_FILES + 1 }, (_, index) => ({ path: 'f' + index + '.ts', size: 1 }));
    assert.match(wholeRepoLimitError({ files, bytes: files.length }) ?? '', /limit is 500/);
    assert.match(wholeRepoLimitError({ files: [], bytes: 16_000_000 }) ?? '', /15\.0/);
    assert.equal(wholeRepoLimitError({ files: [], bytes: 10 }), null);
  });

  it('finds the Move package folder inside a whole repo', () => {
    assert.equal(detectMovePackageDir(SUIOUTKIT), 'contracts/suioutkit');
    assert.equal(detectMovePackageDir(['src/index.ts']), undefined);
  });
});

describe('workspace build files', () => {
  const workspace = {
    workspace: 'fullstack-sui' as const,
    movePackageDir: 'contracts/suioutkit',
    files: {
      'contracts/suioutkit/Move.toml': '[package]',
      'contracts/suioutkit/sources/kit.move': 'module kit::kit {}',
      'sdk/src/index.ts': 'export {}',
    },
  };

  it('hands the compiler only the Move package, re-rooted', () => {
    assert.deepEqual(Object.keys(moveBuildFiles(workspace)).sort(), ['Move.toml', 'sources/kit.move']);
    assert.equal(hasMovePackage(workspace), true);
  });

  it('maps diagnostics back to the full tree', () => {
    const [mapped] = mapDiagnosticsToProject(workspace, [{ severity: 'error', code: 'E1', message: 'x', file: 'sources/kit.move', line: 1 }]);
    assert.equal(mapped.file, 'contracts/suioutkit/sources/kit.move');
  });

  it('has no Move package for a sui-app workspace and leaves templates alone', () => {
    assert.equal(hasMovePackage({ workspace: 'sui-app', files: { 'package.json': '{}' } }), false);
    assert.deepEqual(moveBuildFiles({ workspace: 'sui-app', files: { 'package.json': '{}' } }), {});
    const template = { files: { 'Move.toml': 'a', 'frontend/main.tsx': 'b' } };
    assert.equal(moveBuildFiles(template), template.files);
    assert.equal(hasMovePackage(template), true);
  });
});

/** A fake GitHub with one repo. */
function fakeGitHub(files: Record<string, string>, extra: { kind?: 'anonymous' | 'token' } = {}): GitHubClient & { calls: string[] } {
  const calls: string[] = [];
  return {
    kind: extra.kind ?? 'anonymous',
    calls,
    async json<T>(method: string, path: string) {
      calls.push(method + ' ' + path);
      if (path === '/repos/acme/kit') return { default_branch: 'main' } as T;
      if (path === '/repos/acme/kit/commits/main') return { sha: 'c1' } as T;
      if (path.startsWith('/repos/acme/kit/git/trees/c1')) {
        return { tree: Object.entries(files).map(([p, text]) => ({ path: p, type: 'blob', size: text.length, sha: 's-' + p })) } as T;
      }
      throw new Error('unexpected ' + path);
    },
    async text({ path }) {
      calls.push('TEXT ' + path);
      return files[path];
    },
  };
}

describe('GitHub scan and import', () => {
  const repo: Record<string, string> = {
    'package.json': '{"dependencies":{"@mysten/sui":"1"}}',
    'contracts/kit/Move.toml': '[package]\nname = "kit"\n',
    'contracts/kit/sources/kit.move': 'module kit::kit {}',
    'contracts/kit/README.md': 'readme',
    'web/src/App.tsx': 'export default 1',
    'web/public/logo.png': 'binary',
  };

  it('scans without Move.toml errors and classifies the repo', async () => {
    const scan = await scanGitHubRepo('https://github.com/acme/kit', fakeGitHub({ 'index.js': '1', 'package.json': '{}' }));
    assert.equal(scan.kind, 'general');
    assert.equal(scan.packages.length, 0);
    assert.equal(scan.wholeRepo.files.length, 2);
  });

  it('imports the contract only, re-rooted, with a contract Git link', async () => {
    const client = fakeGitHub(repo);
    const scan = await scanGitHubRepo('github.com/acme/kit', client);
    assert.equal(scan.kind, 'fullstack-sui');
    assert.equal(scan.selectedDir, 'contracts/kit');
    const imported = await downloadGitHubPackage(scan, 'contracts/kit', client);
    assert.deepEqual(Object.keys(imported.files).sort(), ['Move.toml', 'sources/kit.move']);
    assert.equal(imported.name, 'kit');
    assert.equal(imported.git.mode, 'contract');
    assert.equal(imported.git.subdir, 'contracts/kit');
    assert.equal(imported.git.baseCommit, 'c1');
  });

  it('imports the whole repo with movePackageDir set and binaries skipped', async () => {
    const client = fakeGitHub(repo);
    const scan = await scanGitHubRepo('https://github.com/acme/kit', client);
    const progress: number[] = [];
    const imported = await downloadGitHubRepo(scan, { client, onProgress: (done) => progress.push(done) });
    assert.equal(imported.movePackageDir, 'contracts/kit');
    assert.equal(imported.workspace, 'fullstack-sui');
    assert.ok(imported.files['web/src/App.tsx']);
    assert.equal(imported.files['web/public/logo.png'], undefined);
    assert.equal(imported.git.mode, 'repo');
    assert.equal(progress.at(-1), Object.keys(imported.files).length);
  });
});

describe('listUserRepos', () => {
  it('lists public and private repos from /user/repos using the connected client', async () => {
    const calls: string[] = [];
    const client: GitHubClient = {
      kind: 'session',
      async json<T>(method: string, path: string) {
        calls.push(method + ' ' + path);
        return [
          {
            id: 42,
            name: 'secret-move',
            full_name: 'cyb/secret-move',
            owner: { login: 'cyb' },
            description: 'Private Move contract',
            private: true,
            default_branch: 'main',
            updated_at: '2026-12-17T10:00:00Z',
            language: 'Move',
            html_url: 'https://github.com/cyb/secret-move',
          },
        ] as T;
      },
      async text() {
        throw new Error('unused');
      },
    };
    const repos = await listUserRepos(client);
    assert.equal(calls.length, 1);
    assert.match(calls[0], /^GET \/user\/repos\?/);
    assert.deepEqual(repos, [
      {
        id: 42,
        name: 'secret-move',
        fullName: 'cyb/secret-move',
        owner: 'cyb',
        description: 'Private Move contract',
        private: true,
        defaultBranch: 'main',
        updatedAt: '2026-12-17T10:00:00Z',
        language: 'Move',
        htmlUrl: 'https://github.com/cyb/secret-move',
      },
    ]);
  });
});
