// SPDX-License-Identifier: GPL-3.0-only

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DAPP_KIT_VERSION, SUI_VERSION, moveName, moveToml, npmName, projectNameError, starterById, starters } from './starters';
import { nodeRoots } from './runner-protocol';
import { needsNode } from './runner-bridge';

describe('starter names', () => {
  it('sanitizes Move package names', () => {
    assert.equal(moveName('Counter dApp'), 'counter_dapp');
    assert.equal(moveName('  My--Cool  App!! '), 'my_cool_app');
    assert.equal(moveName('2048 game'), 'app_2048_game');
    assert.equal(moveName('Café Ünïcode'), 'cafe_unicode');
    assert.equal(moveName('!!!'), 'my_app');
    assert.ok(moveName('x'.repeat(200)).length <= 48);
    assert.match(moveName('a_' + '_'.repeat(60) + 'b'), /^[a-z][a-z0-9_]*$/);
  });

  it('sanitizes npm names', () => {
    assert.equal(npmName('Counter dApp'), 'counter-dapp');
    assert.equal(npmName('__Hi There__'), 'hi-there');
    assert.equal(npmName('???'), 'my-app');
    assert.ok(npmName('y'.repeat(200)).length <= 60);
  });

  it('validates the name field', () => {
    assert.equal(projectNameError(''), 'Give the project a name.');
    assert.equal(projectNameError('   '), 'Give the project a name.');
    assert.equal(projectNameError('---'), 'Use at least one letter or number.');
    assert.equal(projectNameError('a'.repeat(81)), 'Use a name under 80 characters.');
    assert.equal(projectNameError('Counter'), null);
  });

  it('writes Move.toml with matching package and address names', () => {
    const toml = moveToml('counter_dapp');
    assert.match(toml, /^\[package\]\nname = "counter_dapp"/);
    assert.match(toml, /\[addresses\]\ncounter_dapp = "0x0"/);
    assert.match(toml, /edition = "2024"/);
  });
});

describe('starters', () => {
  it('has the six starters with runtime tags', () => {
    assert.deepEqual(starters.map((item) => item.id), ['move', 'move-react', 'nextjs-sui', 'astro-sui', 'vite-react-sui', 'blank']);
    const runtime = Object.fromEntries(starters.map((item) => [item.id, item.runtime]));
    assert.deepEqual(runtime, { move: 'browser', 'move-react': 'browser', 'nextjs-sui': 'node', 'astro-sui': 'node', 'vite-react-sui': 'node', blank: 'node' });
    assert.equal(starterById('astro-sui')?.name, starters[3].name);
    assert.equal(starterById('nope'), undefined);
  });

  for (const starter of starters) {
    it(starter.id + ' makes valid files', () => {
      const made = starter.create('Counter <dApp> "test"');
      const paths = Object.keys(made.files);
      assert.ok(paths.length > 0);
      for (const path of paths) {
        assert.ok(!path.startsWith('/') && !path.includes('..'), path);
        if (path.endsWith('.json')) assert.doesNotThrow(() => JSON.parse(made.files[path]), path);
      }
      for (const [path, text] of Object.entries(made.files)) {
        if (/\.(tsx?|jsx?|astro|html)$/.test(path)) assert.ok(!text.includes('<dApp>'), 'unescaped name in ' + path);
      }
      const tomlPath = made.movePackageDir ? made.movePackageDir + '/Move.toml' : 'Move.toml';
      if (starter.id !== 'blank') {
        assert.match(made.files[tomlPath] ?? '', /name = "counter_dapp_test"/, tomlPath);
        const moveSources = paths.filter((path) => path.endsWith('.move'));
        assert.ok(moveSources.length > 0);
        assert.ok(moveSources.some((path) => made.files[path].includes('module counter_dapp_test::')), 'module address');
      }
      assert.equal(needsNode({ files: made.files, workspace: made.workspace }), starter.runtime === 'node');
    });
  }

  it('Node starters are full-stack workspaces with a move/ folder and a dev script', () => {
    for (const id of ['nextjs-sui', 'astro-sui', 'vite-react-sui'] as const) {
      const made = starterById(id)!.create('Shop');
      assert.equal(made.workspace, 'fullstack-sui');
      assert.equal(made.movePackageDir, 'move');
      const pkg = JSON.parse(made.files['package.json']) as { name: string; scripts: Record<string, string>; dependencies: Record<string, string> };
      assert.equal(pkg.name, 'shop');
      assert.ok(pkg.scripts.dev, id + ' dev script');
      assert.equal(pkg.dependencies['@mysten/sui'], SUI_VERSION);
      const roots = nodeRoots(made.files);
      assert.equal(roots[0].dir, '');
      assert.equal(roots[0].devScript, 'dev');
    }
    const next = JSON.parse(starterById('nextjs-sui')!.create('a').files['package.json']) as { dependencies: Record<string, string> };
    assert.equal(next.dependencies['@mysten/dapp-kit-react'], DAPP_KIT_VERSION);
    assert.ok(next.dependencies.next);
  });

  it('blank is a general workspace with a package.json', () => {
    const made = starterById('blank')!.create('Scratch');
    assert.equal(made.workspace, 'general');
    assert.ok(made.files['package.json']);
    assert.equal(made.movePackageDir, undefined);
  });
});
