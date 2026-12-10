// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { packageIdFromEffects, readDeployOutcome } from './deploy';
import {
  detectMovePackages,
  filesForNetwork,
  githubOriginLink,
  nearestPackageDir,
  packageFiles,
  packageNameFromToml,
  parseGitHubUrl,
  stripSingleRoot,
  treeRefCandidates,
} from './packages';

describe('parseGitHubUrl', () => {
  it('reads a repository root', () => {
    assert.deepEqual(parseGitHubUrl('https://github.com/MystenLabs/sui.git'), {
      owner: 'MystenLabs',
      repo: 'sui',
    });
  });

  it('keeps a tree path unsplit so a branch can contain slashes', () => {
    assert.deepEqual(parseGitHubUrl('https://github.com/org/repo/tree/framework/testnet/packages/coin'), {
      owner: 'org',
      repo: 'repo',
      tree: { kind: 'tree', segments: ['framework', 'testnet', 'packages', 'coin'] },
    });
    assert.deepEqual(parseGitHubUrl('https://www.github.com/org/repo/blob/main/sources/hello.move'), {
      owner: 'org',
      repo: 'repo',
      tree: { kind: 'blob', segments: ['main', 'sources', 'hello.move'] },
    });
  });

  it('tries the longer branch name before a shorter one', () => {
    assert.deepEqual(treeRefCandidates('tree', ['framework', 'testnet', 'packages', 'coin']).slice(0, 2), [
      { ref: 'framework/testnet/packages/coin' },
      { ref: 'framework/testnet/packages', path: 'coin' },
    ]);
    assert.deepEqual(treeRefCandidates('tree', ['framework', 'testnet', 'packages', 'coin']).at(-1), {
      ref: 'framework',
      path: 'testnet/packages/coin',
    });
    assert.deepEqual(treeRefCandidates('blob', ['main', 'sources', 'hello.move']), [
      { ref: 'main/sources' },
      { ref: 'main', path: 'sources' },
    ]);
  });

  it('rejects other hosts', () => {
    assert.equal(parseGitHubUrl('https://gitlab.com/org/repo'), null);
  });
});

describe('detectMovePackages', () => {
  const tree = [
    'package.json',
    'packages/coin/Move.toml',
    'packages/coin/sources/coin.move',
    'packages/marketplace/Move.toml',
    'packages/marketplace/sources/market.move',
    'packages/marketplace/tests/market_tests.move',
    'crates/sui-framework/packages/sui-framework/Move.toml',
    'crates/sui-framework/packages/sui-framework/sources/coin.move',
    'target/debug/Move.toml',
    'apps/web/src/app.tsx',
  ];

  it('lists move packages and ranks framework checkouts lower', () => {
    const found = detectMovePackages(tree);
    assert.deepEqual(found.map((item) => item.dir), [
      'packages/marketplace',
      'packages/coin',
      'crates/sui-framework/packages/sui-framework',
    ]);
  });

  it('scopes a monorepo path and ignores build output', () => {
    assert.deepEqual(detectMovePackages(tree, 'packages/coin').map((item) => item.dir), ['packages/coin']);
    assert.deepEqual(detectMovePackages(['target/Move.toml', 'README.md']), []);
  });

  it('finds the package that owns a nested file', () => {
    assert.equal(nearestPackageDir(tree, 'packages/coin/sources/coin.move'), 'packages/coin');
    assert.equal(nearestPackageDir(tree, 'apps/web'), null);
  });
});

describe('githubOriginLink', () => {
  it('points a root import at the repository', () => {
    assert.deepEqual(githubOriginLink({
      kind: 'github',
      git: 'https://github.com/SeventhOdyssey71/sui-intents',
      rev: 'main',
    }), {
      owner: 'SeventhOdyssey71',
      repo: 'sui-intents',
      href: 'https://github.com/SeventhOdyssey71/sui-intents',
    });
  });

  it('points a nested package at its folder', () => {
    assert.equal(githubOriginLink({
      kind: 'github',
      git: 'https://github.com/SuirifyProtocol/suirify.git',
      rev: 'main',
      subdir: 'suirify',
    })?.href, 'https://github.com/SuirifyProtocol/suirify/tree/main/suirify');
  });

  it('stays quiet for a template', () => {
    assert.equal(githubOriginLink({ kind: 'template' }), null);
  });
});

describe('project files', () => {
  it('strips the uploaded folder name and keeps one package', () => {
    const stripped = stripSingleRoot({
      'repo/packages/coin/Move.toml': 'name = "coin"\n',
      'repo/packages/coin/sources/coin.move': 'module coin::coin {}',
      'repo/packages/other/Move.toml': 'name = "other"\n',
      'repo/README.md': 'hi',
    });
    assert.deepEqual(packageFiles(stripped, 'packages/coin'), {
      'Move.toml': 'name = "coin"\n',
      'sources/coin.move': 'module coin::coin {}',
    });
    assert.equal(packageNameFromToml(stripped['packages/coin/Move.toml']), 'coin');
  });

  it('rewrites the framework rev used for the selected network', () => {
    const result = filesForNetwork(
      { 'Move.toml': 'rev = "framework/testnet"\n', 'sources/a.move': '' },
      'mainnet',
    );
    assert.equal(result.rewritten, true);
    assert.match(result.files['Move.toml'], /framework\/mainnet/);
    assert.equal(result.files['sources/a.move'], '');
  });
});

describe('deploy result', () => {
  it('reads the published package id', () => {
    const packageId = packageIdFromEffects([
      { objectId: '0xcap', outputState: 'ObjectWrite', idOperation: 'Created' },
      { objectId: '0xpkg', outputState: 'PackageWrite', idOperation: 'Created' },
    ]);
    assert.equal(packageId, '0xpkg');
    assert.deepEqual(readDeployOutcome({
      $kind: 'FailedTransaction',
      FailedTransaction: { digest: 'abc', status: { success: false, error: { message: 'Insufficient gas' } } },
    }), { ok: false, error: 'Insufficient gas' });
  });
});
